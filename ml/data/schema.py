"""Normalized schema and domain constants for the Fair Enough ML pipeline."""

from __future__ import annotations

from dataclasses import dataclass, asdict
from typing import Literal

VerdictLabel = Literal[
    "PERSON_A",
    "PERSON_B",
    "BOTH",
    "NEITHER",
    "INSUFFICIENT_INFORMATION",
]

ReasonCategory = Literal[
    "BROKEN_AGREEMENT",
    "BOUNDARY_RESPECT",
    "COMMUNICATION_GAP",
    "SHARED_RESPONSIBILITY",
    "FINANCIAL_FAIRNESS",
    "TIMELINESS_RESPECT",
    "MUTUAL_FAULT",
    "INSUFFICIENT_CONTEXT",
    "UNSPECIFIED",
]

VERDICT_LABELS: list[str] = [
    "PERSON_A",
    "PERSON_B",
    "BOTH",
    "NEITHER",
    "INSUFFICIENT_INFORMATION",
]

REASON_CATEGORIES: list[str] = [
    "BROKEN_AGREEMENT",
    "BOUNDARY_RESPECT",
    "COMMUNICATION_GAP",
    "SHARED_RESPONSIBILITY",
    "FINANCIAL_FAIRNESS",
    "TIMELINESS_RESPECT",
    "MUTUAL_FAULT",
    "INSUFFICIENT_CONTEXT",
    "UNSPECIFIED",
]

LABEL_TO_ID = {label: i for i, label in enumerate(VERDICT_LABELS)}
ID_TO_LABEL = {i: label for i, label in enumerate(VERDICT_LABELS)}
REASON_TO_ID = {reason: i for i, reason in enumerate(REASON_CATEGORIES)}
ID_TO_REASON = {i: reason for i, reason in enumerate(REASON_CATEGORIES)}


@dataclass(frozen=True)
class DisputeExample:
    argument_a: str
    argument_b: str
    label: str
    reason_category: str
    source: str
    annotation_type: str
    group_id: str | None = None

    def validate(self) -> None:
        if not self.argument_a or not self.argument_a.strip():
            raise ValueError("argument_a must be non-empty.")
        if not self.argument_b or not self.argument_b.strip():
            raise ValueError("argument_b must be non-empty.")
        if self.label not in LABEL_TO_ID:
            raise ValueError(f"Unsupported label: {self.label}")
        if self.reason_category not in REASON_TO_ID:
            raise ValueError(f"Unsupported reason_category: {self.reason_category}")
        if not self.source:
            raise ValueError("source must be recorded for dataset provenance.")
        if self.annotation_type not in {
            "human_reviewed",
            "community_vote_unverified",
            "open_teacher_distilled",
            "synthetic_unit_fixture",
        }:
            raise ValueError(f"Unsupported annotation_type: {self.annotation_type}")

    def to_dict(self) -> dict:
        self.validate()
        return {
            "argument_a": self.argument_a.strip(),
            "argument_b": self.argument_b.strip(),
            "label": self.label,
            "reason_category": self.reason_category,
            "source": self.source,
            "annotation_type": self.annotation_type,
            **({"group_id": self.group_id} if self.group_id else {}),
        }
