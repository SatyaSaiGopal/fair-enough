"""Post-hoc temperature scaling calibration and selective prediction threshold selection.

Never treat raw softmax probabilities as calibrated confidence scores!
Uses an independent calibration split (never train or test).
"""

from __future__ import annotations

import json
import numpy as np
from scipy.optimize import minimize


def softmax_np(logits: np.ndarray, temperature: float = 1.0) -> np.ndarray:
    scaled = logits / max(0.05, temperature)
    shifted = scaled - np.max(scaled, axis=1, keepdims=True)
    exp = np.exp(shifted)
    return exp / np.sum(exp, axis=1, keepdims=True)


def expected_calibration_error(
    probs: np.ndarray, labels: np.ndarray, n_bins: int = 10
) -> float:
    confidences = np.max(probs, axis=1)
    predictions = np.argmax(probs, axis=1)
    correctness = (predictions == labels).astype(np.float64)

    bin_edges = np.linspace(0.0, 1.0, n_bins + 1)
    ece = 0.0
    n = len(labels)
    if n == 0:
        return 0.0

    for i in range(n_bins):
        lo, hi = bin_edges[i], bin_edges[i + 1]
        if i == 0:
            mask = (confidences >= lo) & (confidences <= hi)
        else:
            mask = (confidences > lo) & (confidences <= hi)
        if not np.any(mask):
            continue
        bin_acc = float(np.mean(correctness[mask]))
        bin_conf = float(np.mean(confidences[mask]))
        ece += (np.sum(mask) / n) * abs(bin_acc - bin_conf)
    return float(ece)


def fit_temperature(logits: np.ndarray, labels: np.ndarray) -> dict:
    """Fits scalar temperature T minimizing negative log-likelihood on calibration split."""
    if len(labels) == 0:
        raise ValueError("Calibration set cannot be empty.")

    def nll(temp_arr: np.ndarray) -> float:
        t = float(temp_arr[0])
        probs = np.clip(softmax_np(logits, temperature=t), 1e-12, 1.0)
        return float(-np.mean(np.log(probs[np.arange(len(labels)), labels])))

    raw_probs = softmax_np(logits, temperature=1.0)
    raw_ece = expected_calibration_error(raw_probs, labels)

    res = minimize(nll, x0=np.array([1.0]), bounds=[(0.2, 8.0)], method="L-BFGS-B")
    best_t = float(res.x[0])

    cal_probs = softmax_np(logits, temperature=best_t)
    cal_ece = expected_calibration_error(cal_probs, labels)

    return {
        "temperature": round(best_t, 4),
        "raw_ece": round(raw_ece, 4),
        "calibrated_ece": round(cal_ece, 4),
        "n_calibration": int(len(labels)),
    }


def select_threshold(
    probs: np.ndarray,
    labels: np.ndarray,
    target_accuracy: float = 0.95,
    thresholds: list[float] | None = None,
) -> dict:
    """Sweeps confidence thresholds to report selective accuracy vs coverage and Gemini fallback rate."""
    if thresholds is None:
        thresholds = [round(x, 2) for x in np.arange(0.50, 0.99, 0.02)]

    confidences = np.max(probs, axis=1)
    preds = np.argmax(probs, axis=1)
    n = len(labels)
    curve = []
    chosen = None

    for th in thresholds:
        mask = confidences >= th
        covered = int(np.sum(mask))
        coverage = covered / n if n else 0.0
        sel_acc = float(np.mean(preds[mask] == labels[mask])) if covered > 0 else 0.0
        row = {
            "threshold": th,
            "coverage": round(coverage, 4),
            "gemini_fallback_rate": round(1.0 - coverage, 4),
            "selective_accuracy": round(sel_acc, 4),
            "accepted_count": covered,
        }
        curve.append(row)
        if chosen is None and covered > 0 and sel_acc >= target_accuracy:
            chosen = row

    if chosen is None:
        # Honest reporting: target not reached on calibration set — route conservatively to Gemini.
        chosen = {
            "threshold": 0.95,
            "coverage": curve[-1]["coverage"] if curve else 0.0,
            "gemini_fallback_rate": curve[-1]["gemini_fallback_rate"] if curve else 1.0,
            "selective_accuracy": curve[-1]["selective_accuracy"] if curve else 0.0,
            "accepted_count": curve[-1]["accepted_count"] if curve else 0,
            "note": f"Target {target_accuracy:.0%} selective accuracy was NOT reached; conservative fallback recommended.",
        }

    return {
        "target_accuracy": target_accuracy,
        "recommended": chosen,
        "curve": curve,
    }


def save_calibration_report(path: str, payload: dict) -> None:
    with open(path, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)
