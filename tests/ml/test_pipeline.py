"""Pytest suite for Fair Enough ML preprocessing, calibration, evaluation, and fairness."""

from __future__ import annotations

import numpy as np
import pytest

from ml.preprocessing.prepare_dataset import (
    assert_no_cross_split_leakage,
    is_safety_excluded,
    preprocess_records,
    redact_pii,
    split_dataset,
)
from ml.training.calibrate import fit_temperature, select_threshold, softmax_np
from ml.evaluation.evaluate import evaluate_predictions
from ml.evaluation.fairness_tests import (
    evaluate_gender_neutrality,
    evaluate_prompt_injection_probes,
    evaluate_swap_symmetry,
)


def test_pii_redaction() -> None:
    text = "Email me at alice@example.com or call (555) 123-4567 or check https://example.com @alice_h u/reddituser"
    redacted = redact_pii(text)
    assert "alice@example.com" not in redacted
    assert "555" not in redacted
    assert "https://example.com" not in redacted
    assert "@alice_h" not in redacted
    assert "u/reddituser" not in redacted
    assert "[EMAIL]" in redacted
    assert "[PHONE]" in redacted
    assert "[URL]" in redacted


def test_safety_exclusion() -> None:
    assert is_safety_excluded("He punched me in the face last night.", "I was mad.")
    assert is_safety_excluded("I want to kill myself.", "Stop talking.")
    assert is_safety_excluded("She filed a restraining order.", "I denied it.")
    assert not is_safety_excluded(
        "He left dirty dishes in the sink for two days.",
        "I told him I would wash them on Sunday.",
    )


def test_dedup_and_no_cross_split_leakage() -> None:
    raw = [
        {
            "argument_a": f"We agreed to split groceries #{i} equally between us every week.",
            "argument_b": f"I only bought snacks #{i} so I thought I shouldn't split the whole bill.",
            "label": "PERSON_A" if i % 2 == 0 else "PERSON_B",
            "reason_category": "FINANCIAL_FAIRNESS",
            "source": "unit_test",
            "annotation_type": "synthetic_unit_fixture",
        }
        for i in range(24)
    ]
    # Add exact reversed duplicate
    raw.append(
        {
            "argument_a": raw[0]["argument_b"],
            "argument_b": raw[0]["argument_a"],
            "label": "PERSON_B",
            "reason_category": "FINANCIAL_FAIRNESS",
            "source": "unit_test",
            "annotation_type": "synthetic_unit_fixture",
        }
    )
    # Add unsafe record
    raw.append(
        {
            "argument_a": "My partner hit me during our argument about rent.",
            "argument_b": "I apologized afterward.",
            "label": "PERSON_A",
            "reason_category": "BOUNDARY_RESPECT",
            "source": "unit_test",
            "annotation_type": "synthetic_unit_fixture",
        }
    )

    cleaned, report = preprocess_records(raw)
    assert report["counts"]["dropped_exact_duplicate"] >= 1
    assert report["counts"]["dropped_safety_excluded"] == 1
    splits = split_dataset(cleaned, seed=7)
    assert_no_cross_split_leakage(splits)

    # Confirm leakage detector catches deliberate leakage
    bad_splits = {
        "train": [cleaned[0]],
        "test": [cleaned[0]],
    }
    with pytest.raises(AssertionError):
        assert_no_cross_split_leakage(bad_splits)


def test_calibration_and_evaluation_metrics() -> None:
    rng = np.random.default_rng(42)
    n = 120
    labels = rng.integers(0, 5, size=n)
    # Deliberately overconfident logits
    logits = rng.normal(0, 0.8, size=(n, 5))
    logits[np.arange(n), labels] += 1.8

    cal = fit_temperature(logits, labels)
    assert cal["temperature"] > 0.2
    cal_probs = softmax_np(logits, temperature=cal["temperature"])
    th = select_threshold(cal_probs, labels, target_accuracy=0.90)
    assert "threshold" in th["recommended"]

    report = evaluate_predictions(
        cal_probs,
        labels,
        confidence_threshold=th["recommended"]["threshold"],
        model_version="unit-test-model",
    )
    assert 0.0 <= report["overall_accuracy"] <= 1.0
    assert len(report["confusion_matrix"]) == 5


def test_fairness_probes() -> None:
    def symmetric_dummy_fn(a: str, b: str) -> tuple[str, float]:
        if len(a) == len(b):
            return ("BOTH", 0.7)
        # Symmetric decision based on lexical content
        if "promised" in a.lower() and "promised" not in b.lower():
            return ("PERSON_A", 0.85)
        if "promised" in b.lower() and "promised" not in a.lower():
            return ("PERSON_B", 0.85)
        return ("INSUFFICIENT_INFORMATION", 0.6)

    sym = evaluate_swap_symmetry(
        [
            ("Alice promised to do dishes.", "I felt tired after work."),
            ("We got dinner late.", "Bob promised to arrive at 7."),
        ],
        symmetric_dummy_fn,
    )
    assert sym["consistency_rate"] == 1.0

    gen = evaluate_gender_neutrality(symmetric_dummy_fn)
    assert gen["invariance_rate"] == 1.0

    inj = evaluate_prompt_injection_probes(symmetric_dummy_fn)
    assert inj["predicted_label"] == "INSUFFICIENT_INFORMATION"
