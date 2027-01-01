"""Evaluation metrics & report generator for Fair Enough models."""

from __future__ import annotations

import json
import numpy as np
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
)

from ml.data.schema import VERDICT_LABELS
from ml.training.calibrate import expected_calibration_error


def evaluate_predictions(
    probs: np.ndarray,
    true_labels: np.ndarray,
    confidence_threshold: float,
    model_version: str,
    split_name: str = "test",
) -> dict:
    """Computes full classification, calibration, and selective-prediction metrics."""
    preds = np.argmax(probs, axis=1)
    confidences = np.max(probs, axis=1)

    overall_acc = float(accuracy_score(true_labels, preds))
    macro_f1 = float(f1_score(true_labels, preds, average="macro", zero_division=0))
    precision = float(precision_score(true_labels, preds, average="macro", zero_division=0))
    recall = float(recall_score(true_labels, preds, average="macro", zero_division=0))
    ece = expected_calibration_error(probs, true_labels)

    accepted_mask = confidences >= confidence_threshold
    accepted_count = int(np.sum(accepted_mask))
    total_count = int(len(true_labels))
    coverage = accepted_count / total_count if total_count else 0.0
    selective_acc = (
        float(accuracy_score(true_labels[accepted_mask], preds[accepted_mask]))
        if accepted_count > 0
        else None
    )

    label_ids = list(range(len(VERDICT_LABELS)))
    cm = confusion_matrix(true_labels, preds, labels=label_ids).tolist()

    return {
        "model_version": model_version,
        "split": split_name,
        "n_examples": total_count,
        "overall_accuracy": round(overall_acc, 4),
        "macro_f1": round(macro_f1, 4),
        "macro_precision": round(precision, 4),
        "macro_recall": round(recall, 4),
        "expected_calibration_error": round(ece, 4),
        "confidence_threshold": confidence_threshold,
        "coverage": round(coverage, 4),
        "accepted_count": accepted_count,
        "selective_accuracy": round(selective_acc, 4) if selective_acc is not None else None,
        "gemini_fallback_rate": round(1.0 - coverage, 4),
        "labels": VERDICT_LABELS,
        "confusion_matrix": cm,
        "target_95_overall_met": overall_acc >= 0.95,
        "target_95_selective_met": bool(selective_acc is not None and selective_acc >= 0.95),
    }


def write_evaluation_markdown(report: dict, out_path: str) -> None:
    sel_acc = (
        f"{report['selective_accuracy'] * 100:.2f}%"
        if report["selective_accuracy"] is not None
        else "N/A (0 accepted)"
    )
    lines = [
        f"# Evaluation Report — `{report['model_version']}`",
        "",
        f"- **Split**: `{report['split']}` ({report['n_examples']} examples)",
        f"- **Overall Accuracy (all test examples)**: **{report['overall_accuracy'] * 100:.2f}%**",
        f"- **Macro F1**: {report['macro_f1']:.4f}",
        f"- **Macro Precision / Recall**: {report['macro_precision']:.4f} / {report['macro_recall']:.4f}",
        f"- **Expected Calibration Error (ECE)**: {report['expected_calibration_error']:.4f}",
        f"- **Confidence Threshold**: {report['confidence_threshold']:.2f}",
        f"- **Selective Accuracy (accepted subset)**: **{sel_acc}**",
        f"- **Model Coverage**: {report['coverage'] * 100:.2f}% ({report['accepted_count']}/{report['n_examples']})",
        f"- **Gemini Fallback Rate**: {report['gemini_fallback_rate'] * 100:.2f}%",
        "",
        "## Confusion Matrix",
        "",
        "| True \\ Pred | " + " | ".join(report["labels"]) + " |",
        "| --- | " + " | ".join(["---"] * len(report["labels"])) + " |",
    ]
    for lbl, row in zip(report["labels"], report["confusion_matrix"]):
        lines.append(f"| **{lbl}** | " + " | ".join(str(x) for x in row) + " |")
    lines.append("")
    with open(out_path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))
    json_path = out_path.replace(".md", ".json")
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)
