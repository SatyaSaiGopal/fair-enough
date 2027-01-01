# Fair Enough — ML Pipeline

Reproducible dataset engineering, DistilBERT training, post-hoc calibration, fairness testing, ONNX INT8 export, and CPU benchmarking.

> **Important Honesty Note**: No trained DistilBERT weights are bundled in this repository because large binaries are git-ignored and local development lacks a GPU. Run `ml/training/colab_train.ipynb` on a free Google Colab T4 GPU to train, calibrate, evaluate, and export the model artifact. Until `ML_MODEL_PATH` or `ML_INFERENCE_URL` is configured with a verified artifact, the backend cleanly reports `customMl: "unconfigured"` and routes evaluations to Google Gemini.

## Quick Commands

```bash
# Inspect verified public dataset licenses & caveats
python -m ml.data.download_datasets --dataset registry

# Download auxiliary paired argument dataset (UKPConvArg, CC BY 4.0)
python -m ml.data.download_datasets --dataset ukpconvarg --max-rows 5000

# Preprocess (PII redaction, safety exclusion, dedup, group split, leakage assertion)
python -m ml.preprocessing.prepare_dataset --input ml/data/raw/ukpconvarg_raw.jsonl --output-dir ml/data/processed

# Run ML pipeline unit tests
python -m pytest tests/ml -v
```
