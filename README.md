# Fair Enough — AI-Powered 3D Courtroom

Two sides. One verdict. An entertaining, privacy-first AI virtual courtroom built with **React Three Fiber**, **GSAP**, **Express.js**, **Upstash Redis**, **Ably**, **Google Gemini (`@google/genai`)**, and a reproducible **DistilBERT → ONNX INT8** ML pipeline.

> *For entertainment and reflection only — never legal, medical, or moral advice.*

## Features

- **Cinematic 3D Courtroom**: Procedural dark-walnut courtroom doors opening smoothly (~2.8s, skippable, reduced-motion aware), fluted columns, volumetric god-ray lighting, brass sconces, floating dust motes, dark obsidian marble table, and articulated 3D judge's gavel strike on verdict reveal.
- **2D Fallback & Adaptive Quality**: Automatic DPR scaling for mobile/low-power devices and a graceful atmospheric 2D CSS fallback when WebGL is unavailable.
- **Private Two-Participant Rooms**: Cryptographically secure 6-char room codes, HMAC-signed participant credentials, atomic Redis Lua scripts preventing race conditions and duplicate verdict generation, and automatic 30-minute expiration.
- **Real-Time Sync**: Short-lived, room-scoped Ably tokens with automatic polling fallback when Ably is unconfigured.
- **Hybrid AI Verdict Engine**:
  1. Deterministic serious-dispute safety gate (refuses abuse, violence, self-harm, medical, legal).
  2. Calibrated DistilBERT ONNX INT8 primary classifier (temperature scaling + entropy/margin/OOD/injection checks + template explanations).
  3. Google Gemini structured JSON fallback (`@google/genai`).
- **Privacy First**: Raw arguments are never leaked to the other participant, never logged, and never permanently stored.

## Monorepo Structure

```text
├── api/index.ts              # Vercel serverless Express entrypoint
├── apps/
│   ├── api/                  # Express.js + TypeScript backend
│   └── web/                  # React + Vite + Tailwind + R3F + GSAP frontend
├── packages/shared/          # Shared Zod schemas, safety gates, types
├── ml/                       # Dataset pipeline, DistilBERT training, calibration, fairness, ONNX export
├── tests/                    # Vitest unit/API, Playwright E2E, Pytest ML tests
├── docs/                     # Architecture, ML/Datasets, Security, Deployment guides
└── .github/workflows/ci.yml  # Automated CI pipeline
```

## Quick Start (Local Development)

1. Copy `.env.example` to `.env` and fill in your credentials (or leave external keys blank for zero-config local preview using the in-memory atomic repository and polling fallback — see `/api/health`).
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run API + Web dev servers:
   ```bash
   npm run dev
   ```
   Open `http://localhost:5173`. Open a second browser tab/incognito window to join as Participant B.

## Testing

```bash
npm run typecheck    # TypeScript checks across shared, api, web
npm run build        # Production build of all packages
npm test             # Vitest unit + Supertest integration tests
npm run test:ml      # Python ML pipeline pytest suite
npm run test:e2e     # Playwright 2-session E2E & responsive tests
```

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Datasets & ML Pipeline](docs/DATASETS_AND_ML.md)
- [Security & Privacy](docs/SECURITY_AND_PRIVACY.md)
- [Deployment & Costs](docs/DEPLOYMENT.md)
