# Datasets, Training, Calibration & Fairness

## Researched Public Datasets

| Dataset | Source | License | Suitability & Caveats |
| --- | --- | --- | --- |
| **UKPConvArg1 / UKPConvArg2** | Habernal & Gurevych, TU Darmstadt (`tasksource/ukpconvarg`) | **CC BY 4.0** | Paired arguments with human preference labels. Measures *convincingness*, **not** interpersonal fairness. Kept under `annotation_type: "community_vote_unverified"` for auxiliary pretraining only. |
| **SCRUPLES (Anecdotes & Dilemmas)** | AllenAI (`github.com/allenai/scruples`) | **Research purposes only** (check source terms) | Real-life dilemmas with community votes. Single-perspective anecdotes only — **do not fabricate** missing second-party perspectives or treat Reddit votes as objective truth. |
| **Human-Reviewed Paired Disputes** | Independently authored/reviewed | Internal / project-owned | Primary recommended source for production fine-tuning covering chores, boundaries, expenses, timing, communication, and `BOTH`/`NEITHER`/`INSUFFICIENT_INFORMATION`. |

## Teacher-Student Learning & Terms Compliance

Per Google's **Gemini API Additional Terms of Service**, Gemini outputs **may not** be used to develop competing models or extract/distill underlying capabilities into external models. Consequently:

- This pipeline does **not** harvest Gemini API verdicts to train or fine-tune DistilBERT.
- Private user submissions are **never** stored permanently or used for model training without explicit informed consent.
- If teacher-student distillation is explored later, use permissively licensed open-weights teacher models (e.g., Apache-2.0) and tag all records separately (`annotation_type: "open_teacher_distilled"`).

## Training & Calibration Pipeline

1. **Preprocessing** (`ml/preprocessing/prepare_dataset.py`):
   - PII redaction (`[EMAIL]`, `[PHONE]`, `[URL]`, `[HANDLE]`, `[COMMUNITY_ID]`).
   - Serious-dispute safety exclusion (self-harm, abuse, violence, legal, medical).
   - Canonical symmetric SHA-256 exact deduplication + word-shingle Jaccard near-deduplication (`0.82`).
   - Group-aware split: 70% train / 10% val / 10% calibration / 10% test.
   - Hard cross-split leakage assertion (`assert_no_cross_split_leakage`).
2. **Model** (`ml/training/train_distilbert.py`):
   - Paired-text encoding `[CLS] argument_a [SEP] argument_b [SEP]`.
   - Dual heads: 5-class verdict head + 9-class reason-category head.
   - Class-weighted loss, symmetric A/B swap augmentation, AdamW + linear warmup, early stopping on validation Macro F1.
   - Runnable on free Google Colab T4 GPU via `ml/training/colab_train.ipynb`.
3. **Calibration** (`ml/training/calibrate.py`):
   - Fits post-hoc temperature scaling `T` on the **independent calibration split** minimizing NLL.
   - Sweeps confidence thresholds to report selective accuracy vs coverage vs Gemini fallback rate.
4. **Accuracy Target (95%)**:
   - The 95% target is an engineering goal, **not** a guaranteed outcome.
   - Always report **both** overall test accuracy and selective accuracy on accepted examples alongside coverage %.
   - Never leak test data, prune hard cases, or fabricate numbers.
5. **ONNX Export & Quantization** (`ml/export/export_onnx.py` & `ml/export/benchmark.py`):
   - Exports dual-head DistilBERT to FP32 ONNX (opset 17) and applies dynamic INT8 quantization.
   - Verifies numerical logit parity and packages `vocab.txt` + `model_config.json` directly consumable by `apps/api`.
