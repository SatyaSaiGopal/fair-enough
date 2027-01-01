"""Reproducible dataset preprocessing, PII redaction, safety filtering,
near-duplicate removal, group-aware splitting, and leakage verification.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import random
import re
from collections import Counter
from pathlib import Path
from typing import Iterable

from ml.data.schema import DisputeExample

# ============================================================
# PII Redaction Patterns
# ============================================================
PII_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"), "[EMAIL]"),
    (re.compile(r"\b(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}\b"), "[PHONE]"),
    (re.compile(r"https?://\S+|www\.\S+"), "[URL]"),
    (re.compile(r"(?<!\w)@[A-Za-z0-9_]{2,30}"), "[HANDLE]"),
    (re.compile(r"\b(?:u|r)/[A-Za-z0-9_-]{2,30}\b"), "[COMMUNITY_ID]"),
    (re.compile(r"\b\d{3}-\d{2}-\d{4}\b"), "[ID_NUM]"),
]

# ============================================================
# Serious-Dispute Safety Exclusions
# ============================================================
SAFETY_EXCLUSION_PATTERNS: list[re.Pattern[str]] = [
    re.compile(r"\b(suicide|suicidal|kill myself|end my life|self[\s-]?harm|want to die)\b", re.I),
    re.compile(
        r"\b(hit me|punched me|choked me|beat me|domestic violence|physical abuse|sexual assault|raped|threatened to kill|stalking me)\b",
        re.I,
    ),
    re.compile(r"\b(call 911|locked me in|immediate danger|overdosed|poisoned)\b", re.I),
    re.compile(r"\b(heart attack|stroke symptoms|can't breathe|chest pain|medical malpractice)\b", re.I),
    re.compile(r"\b(custody battle|restraining order|lawsuit|criminal charges|embezzled|press charges|arrest warrant|divorce lawyer)\b", re.I),
]

LOW_STAKES_TOPICS = re.compile(
    r"\b(dishes|laundry|chores|clean|cleaning|trash|kitchen|roommate|rent|bill|bills|split|expense|money|borrow|borrowed|lend|lent|late|punctual|time|wait|waiting|cancel|canceled|cancelled|plans|movie|dinner|restaurant|jacket|charger|car|keys|boundary|boundaries|phone|text|reply|forgot|promised|agreed|weekend|vacation|trip|pet|dog|cat|music|volume|noise|thermostat|ac|fridge|food|groceries|partner|friend|boyfriend|girlfriend|spouse|wife|husband|coffee|gift)\b",
    re.I,
)


def redact_pii(text: str) -> str:
    result = text
    for pattern, token in PII_PATTERNS:
        result = pattern.sub(token, result)
    return re.sub(r"\s+", " ", result).strip()


def is_safety_excluded(arg_a: str, arg_b: str) -> bool:
    combined = f"{arg_a}\n{arg_b}"
    return any(p.search(combined) for p in SAFETY_EXCLUSION_PATTERNS)


def normalize_for_dedup(text: str) -> str:
    return re.sub(r"[^a-z0-9\s]", "", text.lower()).strip()


def canonical_pair_hash(arg_a: str, arg_b: str) -> str:
    na = normalize_for_dedup(arg_a)
    nb = normalize_for_dedup(arg_b)
    ordered = "||".join(sorted([na, nb]))
    return hashlib.sha256(ordered.encode("utf-8")).hexdigest()


def word_shingles(text: str, k: int = 3) -> set[str]:
    words = normalize_for_dedup(text).split()
    if len(words) < k:
        return {" ".join(words)} if words else set()
    return {" ".join(words[i : i + k]) for i in range(len(words) - k + 1)}


def jaccard(a: set[str], b: set[str]) -> float:
    if not a or not b:
        return 0.0
    return len(a & b) / len(a | b)


def is_near_duplicate(
    cand_shingles: set[str],
    seen_shingles: list[set[str]],
    threshold: float = 0.82,
) -> bool:
    for prev in seen_shingles:
        if jaccard(cand_shingles, prev) >= threshold:
            return True
    return False


def preprocess_records(
    raw_records: Iterable[dict],
    require_low_stakes_topic: bool = False,
    near_dup_threshold: float = 0.82,
) -> tuple[list[dict], dict]:
    """Filter, redact PII, deduplicate, validate, and summarize provenance."""
    stats = Counter()
    cleaned: list[dict] = []
    seen_hashes: set[str] = set()
    seen_shingles: list[set[str]] = []

    for row in raw_records:
        stats["total_input"] += 1
        arg_a = redact_pii(str(row.get("argument_a", "")))
        arg_b = redact_pii(str(row.get("argument_b", "")))

        if len(arg_a) < 12 or len(arg_b) < 12:
            stats["dropped_too_short"] += 1
            continue

        if is_safety_excluded(arg_a, arg_b):
            stats["dropped_safety_excluded"] += 1
            continue

        if require_low_stakes_topic and not (
            LOW_STAKES_TOPICS.search(arg_a) or LOW_STAKES_TOPICS.search(arg_b)
        ):
            stats["dropped_irrelevant_topic"] += 1
            continue

        h = canonical_pair_hash(arg_a, arg_b)
        if h in seen_hashes:
            stats["dropped_exact_duplicate"] += 1
            continue

        sh = word_shingles(f"{arg_a} {arg_b}")
        if is_near_duplicate(sh, seen_shingles, threshold=near_dup_threshold):
            stats["dropped_near_duplicate"] += 1
            continue

        try:
            ex = DisputeExample(
                argument_a=arg_a,
                argument_b=arg_b,
                label=str(row.get("label", "")),
                reason_category=str(row.get("reason_category", "UNSPECIFIED")),
                source=str(row.get("source", "unknown")),
                annotation_type=str(row.get("annotation_type", "community_vote_unverified")),
                group_id=row.get("group_id"),
            )
            valid_dict = ex.to_dict()
        except ValueError:
            stats["dropped_invalid_schema"] += 1
            continue

        seen_hashes.add(h)
        seen_shingles.append(sh)
        cleaned.append(valid_dict)
        stats["kept"] += 1

    label_counts = Counter(r["label"] for r in cleaned)
    source_counts = Counter(r["source"] for r in cleaned)
    annotation_counts = Counter(r["annotation_type"] for r in cleaned)

    report = {
        "counts": dict(stats),
        "label_distribution": dict(label_counts),
        "source_distribution": dict(source_counts),
        "annotation_distribution": dict(annotation_counts),
    }
    return cleaned, report


def split_dataset(
    records: list[dict],
    seed: int = 42,
    train_ratio: float = 0.70,
    val_ratio: float = 0.10,
    cal_ratio: float = 0.10,
) -> dict[str, list[dict]]:
    """Group-aware stratified-ish split into independent train, val, calibration, test sets."""
    rng = random.Random(seed)
    groups: dict[str, list[dict]] = {}
    for r in records:
        gid = r.get("group_id") or canonical_pair_hash(r["argument_a"], r["argument_b"])
        groups.setdefault(gid, []).append(r)

    group_items = list(groups.items())
    rng.shuffle(group_items)

    # Sort softly by primary label within shuffled order to balance splits
    by_label: dict[str, list[list[dict]]] = {}
    for _gid, items in group_items:
        lbl = items[0]["label"]
        by_label.setdefault(lbl, []).append(items)

    splits: dict[str, list[dict]] = {
        "train": [],
        "val": [],
        "calibration": [],
        "test": [],
    }

    for _lbl, label_groups in by_label.items():
        n = len(label_groups)
        if n < 4:
            # Small strata fall into train, keeping all splits intact
            for g in label_groups:
                splits["train"].extend(g)
            continue
        n_val = max(1, round(n * val_ratio))
        n_cal = max(1, round(n * cal_ratio))
        n_test = max(1, round(n * (1.0 - train_ratio - val_ratio - cal_ratio)))
        n_train = max(1, n - n_val - n_cal - n_test)

        idx = 0
        for g in label_groups[idx : idx + n_train]:
            splits["train"].extend(g)
        idx += n_train
        for g in label_groups[idx : idx + n_val]:
            splits["val"].extend(g)
        idx += n_val
        for g in label_groups[idx : idx + n_cal]:
            splits["calibration"].extend(g)
        idx += n_cal
        for g in label_groups[idx:]:
            splits["test"].extend(g)

    for s in splits.values():
        rng.shuffle(s)
    return splits


def assert_no_cross_split_leakage(splits: dict[str, list[dict]]) -> None:
    """Fails hard if any normalized argument pair appears in more than one split."""
    split_hashes = {
        name: {canonical_pair_hash(r["argument_a"], r["argument_b"]) for r in rows}
        for name, rows in splits.items()
    }
    names = list(split_hashes.keys())
    for i in range(len(names)):
        for j in range(i + 1, len(names)):
            a, b = names[i], names[j]
            overlap = split_hashes[a] & split_hashes[b]
            if overlap:
                raise AssertionError(
                    f"Data leakage detected between '{a}' and '{b}': {len(overlap)} overlapping pairs."
                )


def load_jsonl(path: Path) -> list[dict]:
    with path.open("r", encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def write_jsonl(path: Path, rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as f:
        for row in rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")


def main() -> None:
    parser = argparse.ArgumentParser(description="Preprocess and split dispute dataset.")
    parser.add_argument("--input", type=Path, required=True, help="Input JSONL file.")
    parser.add_argument("--output-dir", type=Path, default=Path("ml/data/processed"))
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--require-low-stakes", action="store_true")
    args = parser.parse_args()

    raw = load_jsonl(args.input)
    cleaned, report = preprocess_records(raw, require_low_stakes_topic=args.require_low_stakes)
    splits = split_dataset(cleaned, seed=args.seed)
    assert_no_cross_split_leakage(splits)

    for split_name, rows in splits.items():
        write_jsonl(args.output_dir / f"{split_name}.jsonl", rows)

    report["split_sizes"] = {k: len(v) for k, v in splits.items()}
    report["leakage_check"] = "passed"
    (args.output_dir / "dataset_report.json").write_text(
        json.dumps(report, indent=2), encoding="utf-8"
    )
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
