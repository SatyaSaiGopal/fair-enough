"""Paired-text multi-task DistilBERT trainer for Fair Enough.

Architecture:
- Backbone: distilbert-base-uncased
- Input: Paired encoding (argument_a, argument_b) preserving relational context
- Head 1: Verdict classification (5 classes: PERSON_A, PERSON_B, BOTH, NEITHER, INSUFFICIENT_INFORMATION)
- Head 2: Reason category classification (9 classes for template-validated explanations)
- Training: Class-weighted cross-entropy, reproducible seeds, optional symmetric A/B swap
  augmentation on PERSON_A/PERSON_B examples, early stopping on validation macro F1,
  and best-checkpoint saving.
"""

from __future__ import annotations

import argparse
import json
import os
import random
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
from sklearn.metrics import f1_score
from torch.utils.data import DataLoader, Dataset
from transformers import AutoModel, AutoTokenizer, get_linear_schedule_with_warmup

from ml.data.schema import (
    LABEL_TO_ID,
    REASON_CATEGORIES,
    REASON_TO_ID,
    VERDICT_LABELS,
)


def set_seed(seed: int) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def swap_verdict_label(label: str) -> str:
    if label == "PERSON_A":
        return "PERSON_B"
    if label == "PERSON_B":
        return "PERSON_A"
    return label


class PairedDisputeDataset(Dataset):
    def __init__(
        self,
        records: list[dict],
        tokenizer,
        max_length: int = 256,
        augment_swap: bool = False,
    ) -> None:
        self.samples: list[dict] = []
        for r in records:
            self.samples.append(r)
            if augment_swap and r["label"] in {"PERSON_A", "PERSON_B", "BOTH", "NEITHER", "INSUFFICIENT_INFORMATION"}:
                self.samples.append(
                    {
                        **r,
                        "argument_a": r["argument_b"],
                        "argument_b": r["argument_a"],
                        "label": swap_verdict_label(r["label"]),
                    }
                )
        self.tokenizer = tokenizer
        self.max_length = max_length

    def __len__(self) -> int:
        return len(self.samples)

    def __getitem__(self, idx: int) -> dict[str, torch.Tensor]:
        row = self.samples[idx]
        encoded = self.tokenizer(
            row["argument_a"],
            row["argument_b"],
            truncation=True,
            padding="max_length",
            max_length=self.max_length,
            return_tensors="pt",
        )
        return {
            "input_ids": encoded["input_ids"].squeeze(0),
            "attention_mask": encoded["attention_mask"].squeeze(0),
            "verdict_label": torch.tensor(LABEL_TO_ID[row["label"]], dtype=torch.long),
            "reason_label": torch.tensor(
                REASON_TO_ID.get(row.get("reason_category", "UNSPECIFIED"), REASON_TO_ID["UNSPECIFIED"]),
                dtype=torch.long,
            ),
        }


class DualHeadDistilBERT(nn.Module):
    def __init__(
        self,
        model_name: str,
        num_verdicts: int = len(VERDICT_LABELS),
        num_reasons: int = len(REASON_CATEGORIES),
        dropout: float = 0.2,
    ) -> None:
        super().__init__()
        self.encoder = AutoModel.from_pretrained(model_name)
        hidden = self.encoder.config.hidden_size
        self.dropout = nn.Dropout(dropout)
        self.verdict_head = nn.Linear(hidden, num_verdicts)
        self.reason_head = nn.Linear(hidden, num_reasons)

    def forward(
        self, input_ids: torch.Tensor, attention_mask: torch.Tensor
    ) -> tuple[torch.Tensor, torch.Tensor]:
        outputs = self.encoder(input_ids=input_ids, attention_mask=attention_mask)
        cls = outputs.last_hidden_state[:, 0, :]
        cls = self.dropout(cls)
        return self.verdict_head(cls), self.reason_head(cls)


def load_jsonl(path: Path) -> list[dict]:
    with path.open("r", encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def compute_class_weights(records: list[dict], num_classes: int, label_map: dict[str, int], key: str) -> torch.Tensor:
    counts = np.zeros(num_classes, dtype=np.float32)
    for r in records:
        idx = label_map.get(r.get(key, ""), -1)
        if 0 <= idx < num_classes:
            counts[idx] += 1.0
    total = max(1.0, counts.sum())
    weights = np.where(counts > 0, total / (num_classes * counts), 1.0)
    return torch.tensor(np.clip(weights, 0.25, 5.0), dtype=torch.float32)


def train(args: argparse.Namespace) -> None:
    set_seed(args.seed)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

    train_records = load_jsonl(args.data_dir / "train.jsonl")
    val_records = load_jsonl(args.data_dir / "val.jsonl")

    tokenizer = AutoTokenizer.from_pretrained(args.model_name)
    train_ds = PairedDisputeDataset(
        train_records,
        tokenizer,
        max_length=args.max_length,
        augment_swap=not args.no_swap_augmentation,
    )
    val_ds = PairedDisputeDataset(val_records, tokenizer, max_length=args.max_length, augment_swap=False)

    train_loader = DataLoader(train_ds, batch_size=args.batch_size, shuffle=True)
    val_loader = DataLoader(val_ds, batch_size=args.batch_size, shuffle=False)

    model = DualHeadDistilBERT(args.model_name, dropout=args.dropout).to(device)

    verdict_weights = compute_class_weights(train_ds.samples, len(VERDICT_LABELS), LABEL_TO_ID, "label").to(device)
    verdict_loss_fn = nn.CrossEntropyLoss(weight=verdict_weights)
    reason_loss_fn = nn.CrossEntropyLoss()

    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=args.weight_decay)
    total_steps = max(1, len(train_loader) * args.epochs)
    scheduler = get_linear_schedule_with_warmup(
        optimizer, num_warmup_steps=int(total_steps * 0.1), num_training_steps=total_steps
    )

    args.output_dir.mkdir(parents=True, exist_ok=True)
    best_f1 = -1.0
    patience_left = args.patience
    history: list[dict] = []

    for epoch in range(1, args.epochs + 1):
        model.train()
        running_loss = 0.0
        for batch in train_loader:
            optimizer.zero_grad()
            input_ids = batch["input_ids"].to(device)
            attention_mask = batch["attention_mask"].to(device)
            v_labels = batch["verdict_label"].to(device)
            r_labels = batch["reason_label"].to(device)

            v_logits, r_logits = model(input_ids, attention_mask)
            loss = verdict_loss_fn(v_logits, v_labels) + args.reason_loss_weight * reason_loss_fn(r_logits, r_labels)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            scheduler.step()
            running_loss += float(loss.item())

        model.eval()
        preds, truths = [], []
        with torch.no_grad():
            for batch in val_loader:
                v_logits, _ = model(
                    batch["input_ids"].to(device),
                    batch["attention_mask"].to(device),
                )
                preds.extend(torch.argmax(v_logits, dim=-1).cpu().tolist())
                truths.extend(batch["verdict_label"].tolist())

        val_f1 = float(f1_score(truths, preds, average="macro", zero_division=0))
        val_acc = float(np.mean(np.array(preds) == np.array(truths))) if truths else 0.0
        avg_loss = running_loss / max(1, len(train_loader))
        entry = {
            "epoch": epoch,
            "train_loss": round(avg_loss, 4),
            "val_macro_f1": round(val_f1, 4),
            "val_accuracy": round(val_acc, 4),
        }
        history.append(entry)
        print(json.dumps(entry))

        if val_f1 > best_f1:
            best_f1 = val_f1
            patience_left = args.patience
            torch.save(model.state_dict(), args.output_dir / "best_model.pt")
            tokenizer.save_pretrained(args.output_dir)
        else:
            patience_left -= 1
            if patience_left <= 0:
                print(f"Early stopping at epoch {epoch} (best val_macro_f1={best_f1:.4f}).")
                break

    meta = {
        "model_name": args.model_name,
        "model_version": args.model_version,
        "max_length": args.max_length,
        "seed": args.seed,
        "epochs_requested": args.epochs,
        "lr": args.lr,
        "batch_size": args.batch_size,
        "dropout": args.dropout,
        "swap_augmentation": not args.no_swap_augmentation,
        "label_map": VERDICT_LABELS,
        "reason_label_map": REASON_CATEGORIES,
        "best_val_macro_f1": round(best_f1, 4),
        "device": str(device),
        "train_examples": len(train_records),
        "train_examples_with_aug": len(train_ds),
        "val_examples": len(val_records),
        "history": history,
    }
    (args.output_dir / "training_manifest.json").write_text(
        json.dumps(meta, indent=2), encoding="utf-8"
    )
    print(f"Saved best checkpoint and manifest to {args.output_dir}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Train dual-head paired DistilBERT model.")
    parser.add_argument("--data-dir", type=Path, default=Path("ml/data/processed"))
    parser.add_argument("--output-dir", type=Path, default=Path("ml/models/distilbert-v1"))
    parser.add_argument("--model-name", type=str, default="distilbert-base-uncased")
    parser.add_argument("--model-version", type=str, default="distilbert-fairness-v1")
    parser.add_argument("--max-length", type=int, default=256)
    parser.add_argument("--epochs", type=int, default=6)
    parser.add_argument("--batch-size", type=int, default=16)
    parser.add_argument("--lr", type=float, default=2e-5)
    parser.add_argument("--weight-decay", type=float, default=0.01)
    parser.add_argument("--dropout", type=float, default=0.2)
    parser.add_argument("--reason-loss-weight", type=float, default=0.35)
    parser.add_argument("--patience", type=int, default=2)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--no-swap-augmentation", action="store_true")
    args = parser.parse_args()
    train(args)


if __name__ == "__main__":
    os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")
    main()
