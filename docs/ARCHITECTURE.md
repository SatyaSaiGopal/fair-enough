# Architecture — Fair Enough (Who's Right?)

## System Overview

Fair Enough is a full-stack monorepo combining a cinematic React Three Fiber courtroom UI, a stateless Express.js API deployed as a Vercel Serverless Function, atomic temporary session state in Upstash Redis, room-scoped real-time fanout via Ably, and a modular hybrid AI verdict engine.

```text
┌─────────────────────────┐       HTTPS REST (Bearer PT)        ┌──────────────────────────┐
│  React + R3F + GSAP     │ ──────────────────────────────────► │  Express.js API          │
│  (apps/web)             │ ◄────────────────────────────────── │  (apps/api, Vercel Fn)   │
└───────────┬─────────────┘                                     └────┬────────┬────────┬───┘
            │ Ably Subscribe (short-lived scoped token)              │        │        │
            ▼                                                        ▼        ▼        ▼
┌─────────────────────────┐                                   ┌─────────┐ ┌───────┐ ┌──────────────────┐
│  Ably Realtime Channel  │ ◄──── publish events (no text) ── │ Upstash │ │ Ably  │ │ Hybrid Evaluator │
│  room:{CODE}            │                                   │  Redis  │ │ REST  │ │ 1. Safety Gate   │
└─────────────────────────┘                                   │ (Lua)   │ └───────┘ │ 2. Custom ML     │
                                                              └─────────┘           │ 3. Gemini API    │
                                                                                    └──────────────────┘
```

## Room State Machine

```text
WAITING_FOR_PARTICIPANT
   └─ (Participant B joins atomically) ──► WAITING_FOR_SUBMISSIONS
                                               └─ (both submit, lock claimed) ──► PROCESSING
                                                                                     ├─ (valid verdict) ──► VERDICT_READY
                                                                                     └─ (provider err)  ──► RETRYABLE_ERROR
                                                                                                               └─ (POST /retry) ──► PROCESSING
(Any state after TTL=1800s) ──► EXPIRED (deleted automatically by Redis TTL)
```

## Concurrency & Atomicity

All critical transitions run inside Redis Lua scripts (`apps/api/src/repositories/roomRepository.ts`):

- `joinRoomAtomic`: Strictly caps room occupancy at 2 participants (A and B). Simultaneous joins yield `200 OK` and `409 ROOM_FULL`.
- `submitArgumentAtomic`: Verifies participant ID ownership, supports idempotency keys, prevents overwrites, and reports `bothSubmitted`.
- `claimVerdictJobAtomic`: Uses a unique `lockId` and expiration timestamp (`PROCESSING_LOCK_TTL_SECONDS`). Simultaneous submissions trigger **exactly one** AI evaluation. If a worker crashes, an expired lock can be safely reclaimed.
- `saveVerdictAtomic` / `markVerdictErrorAtomic`: Conditionally commit only if `processingLockId` matches the caller.

## Hybrid AI Provider Architecture

1. **Deterministic Safety Gate** (`checkSeriousDisputeSafety`): Intercepts self-harm, violence/abuse, immediate danger, medical emergencies, and legal/criminal disputes before any AI call, returning a neutral care notice.
2. **Primary Provider (`CustomMlProvider`)**:
   - Local ONNX Runtime (`onnxruntime-node`) reusing a warm `InferenceSession` across invocations, OR
   - External HTTP inference endpoint (`ML_INFERENCE_URL`).
   - Returns predicted label, raw confidence, temperature-calibrated confidence, reason category, entropy, top-2 margin, OOD unknown-token ratio, and prompt-injection flag.
   - Accepted **only** when calibrated confidence ≥ `ML_CONFIDENCE_THRESHOLD`, entropy ≤ `0.65`, margin ≥ `0.25`, OOD ratio ≤ `0.18`, no prompt-injection signals, and a validated reason-category explanation template exists.
3. **Secondary Provider (`GoogleGeminiProvider`)**:
   - Official `@google/genai` SDK with configurable `GEMINI_MODEL`.
   - Structured JSON output (`responseSchema` + Zod validation).
   - Untrusted participant text framed inside JSON delimiters; bounded retries & timeouts.
   - If unavailable or quota-exhausted, transitions to `RETRYABLE_ERROR` rather than fabricating a verdict.
