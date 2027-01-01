"""Export trained dual-head DistilBERT PyTorch checkpoint to ONNX + INT8 quantization.

Outputs:
- model.onnx (FP32)
- model.int8.onnx (dynamic INT8 quantized for CPU deployment)
- vocab.txt + model_config.json (consumed directly by apps/api OnnxLocalMlProvider)
- export_parity_report.json (max logit diff & size reduction)
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import onnxruntime as ort
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from transformers import AutoTokenizer

from ml.data.schema import REASON_CATEGORIES, VERDICT_LABELS
from ml.training.train_distilbert import DualHeadDistilBERT


def export_and_quantize(
    checkpoint_dir: Path,
    output_dir: Path,
    model_name: str = "distilbert-base-uncased",
    max_length: int = 256,
    temperature: float = 1.0,
    model_version: str = "distilbert-onnx-int8-v1",
) -> dict:
    output_dir.mkdir(parents=True, exist_ok=True)
    tokenizer = AutoTokenizer.from_pretrained(checkpoint_dir)
    model = DualHeadDistilBERT(model_name)
    model.load_state_dict(torch.load(checkpoint_dir / "best_model.pt", map_location="cpu"))
    model.eval()

    dummy = tokenizer(
        "We agreed to split the bill evenly.",
        "I thought you were paying this time.",
        padding="max_length",
        truncation=True,
        max_length=max_length,
        return_tensors="pt",
    )

    fp32_path = output_dir / "model.onnx"
    int8_path = output_dir / "model.int8.onnx"

    torch.onnx.export(
        model,
        (dummy["input_ids"], dummy["attention_mask"]),
        str(fp32_path),
        input_names=["input_ids", "attention_mask"],
        output_names=["logits", "reason_logits"],
        dynamic_axes={
            "input_ids": {0: "batch_size"},
            "attention_mask": {0: "batch_size"},
            "logits": {0: "batch_size"},
            "reason_logits": {0: "batch_size"},
        },
        opset_version=17,
    )

    quantize_dynamic(
        model_input=str(fp32_path),
        model_output=str(int8_path),
        weight_type=QuantType.QInt8,
    )

    # Parity verification: PyTorch vs ONNX FP32 vs ONNX INT8
    with torch.no_grad():
        pt_v, pt_r = model(dummy["input_ids"], dummy["attention_mask"])
        pt_logits = pt_v.numpy()

    feeds = {
        "input_ids": dummy["input_ids"].numpy().astype(np.int64),
        "attention_mask": dummy["attention_mask"].numpy().astype(np.int64),
    }
    fp32_sess = ort.InferenceSession(str(fp32_path), providers=["CPUExecutionProvider"])
    int8_sess = ort.InferenceSession(str(int8_path), providers=["CPUExecutionProvider"])

    fp32_logits = fp32_sess.run(["logits"], feeds)[0]
    int8_logits = int8_sess.run(["logits"], feeds)[0]

    # Save tokenizer vocab + model_config.json for Node.js onnxruntime-node
    tokenizer.save_vocabulary(str(output_dir))
    model_config = {
        "modelVersion": model_version,
        "temperature": temperature,
        "maxLength": max_length,
        "labelMap": VERDICT_LABELS,
        "reasonLabelMap": REASON_CATEGORIES,
        "vocabFile": "vocab.txt",
    }
    (output_dir / "model_config.json").write_text(json.dumps(model_config, indent=2), encoding="utf-8")

    fp32_mb = fp32_path.stat().st_size / (1024 * 1024)
    int8_mb = int8_path.stat().st_size / (1024 * 1024)
    report = {
        "fp32_size_mb": round(fp32_mb, 2),
        "int8_size_mb": round(int8_mb, 2),
        "size_reduction_pct": round((1.0 - int8_mb / fp32_mb) * 100, 1) if fp32_mb else 0.0,
        "max_abs_diff_pt_vs_fp32": round(float(np.max(np.abs(pt_logits - fp32_logits))), 6),
        "max_abs_diff_fp32_vs_int8": round(float(np.max(np.abs(fp32_logits - int8_logits))), 4),
        "top_class_match_int8": bool(np.argmax(pt_logits) == np.argmax(int8_logits)),
    }
    (output_dir / "export_parity_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description="Export and INT8-quantize DistilBERT to ONNX.")
    parser.add_argument("--checkpoint-dir", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, default=Path("ml/models/onnx"))
    parser.add_argument("--model-name", type=str, default="distilbert-base-uncased")
    parser.add_argument("--max-length", type=int, default=256)
    parser.add_argument("--temperature", type=float, default=1.0)
    args = parser.parse_args()
    export_and_quantize(
        checkpoint_dir=args.checkpoint_dir,
        output_dir=args.output_dir,
        model_name=args.model_name,
        max_length=args.max_length,
        temperature=args.temperature,
    )


if __name__ == "__main__":
    main()
