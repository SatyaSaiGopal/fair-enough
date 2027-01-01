# Security & Privacy — Fair Enough

## Controls Implemented

- **No Room-Code-Only Auth**: Room codes locate sessions; every protected endpoint (`GET /api/rooms/:code`, `submit`, `verdict`, `retry`, `POST /api/realtime/token`) requires an HMAC-SHA256 signed participant token (`FE-PT`) verified with `crypto.timingSafeEqual`.
- **Cross-Room & Cross-Slot Isolation**: Tokens bind `roomId`, `roomCode`, `participantId`, and `slot`. Reusing a token across rooms returns `403 Forbidden`.
- **Zero Private-Argument Leakage**: `RoomService.toPublicRoomState()` projects only boolean `submitted` flags, connection state, and final verdict metadata. Raw argument text is never included in room-status responses, Ably events, or application logs.
- **Ably Least Privilege**: `POST /api/realtime/token` issues 15-minute Ably TokenRequests scoped solely to `["subscribe", "presence"]` on `room:{CODE}`. Clients cannot spoof verdict broadcasts.
- **Cryptographic IDs & Rejection Sampling**: Room codes use `crypto.randomBytes` with rejection sampling over an unambiguous 32-character alphabet.
- **Rate Limiting**: Redis-backed atomic sliding-window rate limiter on all `/api/rooms` and `/api/realtime` endpoints plus a stricter join bucket to deter room-code brute forcing. Client IPs are HMAC-hashed before storage.
- **Prompt Injection Defense**: Participant arguments are framed inside explicit JSON data delimiters with untrusted-data system instructions, checked for injection signals (which disable ML auto-acceptance), and validated strictly against Zod output schemas.
- **Security Headers & CORS**: Helmet on Express, strict origin allowlist, `16kb` JSON payload cap, strict CSP headers configured in `vercel.json`.
- **No Permanent Retention / No Analytics**: Rooms automatically expire via Redis TTL (default 30 minutes). Zero third-party analytics or tracking scripts are included.

## User Disclosures

- Both participants see a clear disclosure in the room footer stating submissions stay private until expiration (30 min) and may be sent to Google Gemini when the primary model is uncertain or unavailable.
- Every verdict carries an explicit entertainment/reflection disclaimer stating it is not legal, medical, or moral advice.
