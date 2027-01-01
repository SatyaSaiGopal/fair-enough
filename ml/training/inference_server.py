"""Zero-dependency HTTP inference microservice for serving the INT8 ONNX model
on a free CPU container host (e.g. Hugging Face Spaces / Render / Fly.io free tier)
when serverless Vercel bundle/memory limits make direct in-function ONNX impractical.
"""

from __future__ import annotations

import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import numpy as np
import onnxruntime as ort
from transformers import AutoTokenizer

MODEL_DIR = Path(os.environ.get("ONNX_MODEL_DIR", "ml/models/onnx"))
API_KEY = os.environ.get("ML_INFERENCE_API_KEY", "").strip()

META = json.loads((MODEL_DIR / "model_config.json").read_text(encoding="utf-8"))
TOKENIZER = AutoTokenizer.from_pretrained(str(MODEL_DIR))
SESSION = ort.InferenceSession(str(MODEL_DIR / "model.int8.onnx"), providers=["CPUExecutionProvider"])


def softmax(x: np.ndarray, temp: float = 1.0) -> np.ndarray:
    scaled = x / max(0.05, temp)
    shifted = scaled - np.max(scaled)
    e = np.exp(shifted)
    return e / np.sum(e)


class InferenceHandler(BaseHTTPRequestHandler):
    def _send_json(self, status: int, body: dict) -> None:
        raw = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:
        if self.path == "/health":
            self._send_json(200, {"status": "ok", "modelVersion": META["modelVersion"]})
            return
        self._send_json(404, {"error": "not_found"})

    def do_POST(self) -> None:
        if self.path != "/predict":
            self._send_json(404, {"error": "not_found"})
            return
        if API_KEY:
            auth = self.headers.get("Authorization", "")
            if auth != f"Bearer {API_KEY}":
                self._send_json(401, {"error": "unauthorized"})
                return
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0 or length > 8192:
            self._send_json(400, {"error": "invalid_payload_size"})
            return
        payload = json.loads(self.rfile.read(length).decode("utf-8"))
        arg_a = str(payload.get("argument_a", "")).strip()
        arg_b = str(payload.get("argument_b", "")).strip()
        if not arg_a or not arg_b:
            self._send_json(400, {"error": "missing_arguments"})
            return

        enc = TOKENIZER(
            arg_a,
            arg_b,
            truncation=True,
            padding="max_length",
            max_length=int(META.get("maxLength", 256)),
            return_tensors="np",
        )
        feeds = {
            "input_ids": enc["input_ids"].astype(np.int64),
            "attention_mask": enc["attention_mask"].astype(np.int64),
        }
        outputs = SESSION.run(None, feeds)
        logits = outputs[0][0]
        raw_probs = softmax(logits, 1.0)
        cal_probs = softmax(logits, float(META.get("temperature", 1.0)))

        top_idx = int(np.argmax(cal_probs))
        sorted_p = np.sort(cal_probs)[::-1]
        margin = float(sorted_p[0] - sorted_p[1]) if len(sorted_p) > 1 else 1.0
        entropy = float(-np.sum(cal_probs * np.log(np.clip(cal_probs, 1e-12, 1.0))) / np.log(len(cal_probs)))

        reason_category = "UNSPECIFIED"
        reason_conf = 0.0
        if len(outputs) > 1 and META.get("reasonLabelMap"):
            r_probs = softmax(outputs[1][0], 1.0)
            r_idx = int(np.argmax(r_probs))
            reason_category = META["reasonLabelMap"][r_idx]
            reason_conf = float(r_probs[r_idx])

        self._send_json(
            200,
            {
                "label": META["labelMap"][top_idx],
                "rawConfidence": float(np.max(raw_probs)),
                "calibratedConfidence": float(cal_probs[top_idx]),
                "reasonCategory": reason_category,
                "reasonConfidence": reason_conf,
                "uncertainty": {
                    "entropy": entropy,
                    "margin": margin,
                    "outOfDomainScore": 0.0,
                    "promptInjectionDetected": False,
                },
                "modelVersion": META["modelVersion"],
            },
        )

    def log_message(self, format: str, *args) -> None:
        # Suppress request body logging for participant privacy
        return


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8080"))
    server = HTTPServer(("0.0.0.0", port), InferenceHandler)
    print(f"Serving ONNX model on :{port}")
    server.serve_forever()
