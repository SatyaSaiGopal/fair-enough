"""CPU cold-start, warm-start latency, and memory footprint benchmark for ONNX models."""

from __future__ import annotations

import argparse
import json
import time
import tracemalloc
from pathlib import Path

import numpy as np
import onnxruntime as ort


def benchmark_onnx(model_path: Path, max_length: int = 256, runs: int = 50) -> dict:
    tracemalloc.start()
    t0 = time.perf_counter()
    session = ort.InferenceSession(str(model_path), providers=["CPUExecutionProvider"])
    cold_start_ms = (time.perf_counter() - t0) * 1000.0
    _, peak_bytes = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    feeds = {
        "input_ids": np.ones((1, max_length), dtype=np.int64),
        "attention_mask": np.ones((1, max_length), dtype=np.int64),
    }
    # Warmup
    for _ in range(5):
        session.run(None, feeds)

    latencies = []
    for _ in range(runs):
        ts = time.perf_counter()
        session.run(None, feeds)
        latencies.append((time.perf_counter() - ts) * 1000.0)

    arr = np.array(latencies)
    return {
        "model_path": str(model_path),
        "model_size_mb": round(model_path.stat().st_size / (1024 * 1024), 2),
        "cold_start_ms": round(cold_start_ms, 2),
        "warm_mean_ms": round(float(arr.mean()), 2),
        "warm_p50_ms": round(float(np.percentile(arr, 50)), 2),
        "warm_p95_ms": round(float(np.percentile(arr, 95)), 2),
        "python_traced_peak_mb": round(peak_bytes / (1024 * 1024), 2),
        "runs": runs,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Benchmark ONNX CPU inference.")
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--max-length", type=int, default=256)
    parser.add_argument("--runs", type=int, default=50)
    args = parser.parse_args()
    print(json.dumps(benchmark_onnx(args.model, args.max_length, args.runs), indent=2))


if __name__ == "__main__":
    main()
