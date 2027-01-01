"""Approved public dataset downloader with provenance & license checks.

Datasets researched and documented:
1. UKPConvArg1 / UKPConvArg2 (TU Darmstadt UKP Lab) — License: CC BY 4.0
   Note: Measures argument *convincingness*, NOT interpersonal fairness.
   Useful ONLY as auxiliary paired-argument pretraining/benchmarking — never
   assume a persuasive argument is morally right.
2. SCRUPLES (AllenAI) — Research-only license disclaimer; sourced from Reddit.
   Note: Single-perspective anecdotes with community votes; DO NOT fabricate
   missing second-party accounts and treat them as real perspectives.
3. Custom Human-Reviewed Paired Disputes (recommended primary source for
   production DistilBERT fine-tuning via independent annotation).

Gemini API outputs are NOT used here because Google's Gemini API Terms of
Service prohibit using outputs to train competing models / unauthorized extraction.
"""

from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path


DATASET_REGISTRY = {
    "ukpconvarg": {
        "hf_id": "tasksource/ukpconvarg",
        "license": "CC-BY-4.0",
        "provenance": "Habernal & Gurevych, TU Darmstadt (ACL 2016)",
        "caveat": "Convincingness != fairness. Keep annotation_type distinct from human_reviewed.",
        "allowed_for_commercial": True,
    },
    "scruples_metadata_only": {
        "repo_url": "https://github.com/allenai/scruples",
        "license": "Research purposes only (see AllenAI README + original source terms)",
        "provenance": "Lourie et al., AllenAI (AAAI 2021)",
        "caveat": "Community votes != objective truth. Single perspective only; do not fabricate opponent perspective.",
        "allowed_for_commercial": False,
    },
}


def download_ukpconvarg(output_dir: Path, max_rows: int = 5000) -> Path:
    from datasets import load_dataset  # Lazy import so metadata checks work offline

    output_dir.mkdir(parents=True, exist_ok=True)
    ds = load_dataset("tasksource/ukpconvarg", split="train")
    out_file = output_dir / "ukpconvarg_raw.jsonl"
    written = 0
    with out_file.open("w", encoding="utf-8") as f:
        for row in ds:
            if written >= max_rows:
                break
            arg_a = str(row.get("a1", "")).strip()
            arg_b = str(row.get("a2", "")).strip()
            if not arg_a or not arg_b:
                continue
            label_raw = str(row.get("label", "")).strip()
            if label_raw not in {"a1", "a2", "0", "1"}:
                continue
            label = "PERSON_A" if label_raw in {"a1", "0"} else "PERSON_B"
            record = {
                "argument_a": arg_a,
                "argument_b": arg_b,
                "label": label,
                "reason_category": "UNSPECIFIED",
                "source": "ukpconvarg_cc_by_4",
                "annotation_type": "community_vote_unverified",
            }
            f.write(json.dumps(record, ensure_ascii=False) + "\n")
            written += 1

    manifest = {
        "dataset": "ukpconvarg",
        "rows_written": written,
        "registry_info": DATASET_REGISTRY["ukpconvarg"],
        "downloaded_at": datetime.now(timezone.utc).isoformat(),
    }
    (output_dir / "ukpconvarg_manifest.json").write_text(
        json.dumps(manifest, indent=2), encoding="utf-8"
    )
    print(f"Downloaded {written} paired rows to {out_file}")
    return out_file


def main() -> None:
    parser = argparse.ArgumentParser(description="Download approved public datasets.")
    parser.add_argument(
        "--dataset",
        choices=["ukpconvarg", "registry"],
        default="registry",
        help="Dataset to download or 'registry' to print verified licensing info.",
    )
    parser.add_argument("--output-dir", type=Path, default=Path("ml/data/raw"))
    parser.add_argument("--max-rows", type=int, default=5000)
    args = parser.parse_args()

    if args.dataset == "registry":
        print(json.dumps(DATASET_REGISTRY, indent=2))
        return

    if args.dataset == "ukpconvarg":
        download_ukpconvarg(args.output_dir, max_rows=args.max_rows)


if __name__ == "__main__":
    main()
