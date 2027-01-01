# Deployment & Cost Guide (₹0 Target)

## Prerequisites (Free Tiers)

1. **Upstash Redis** (free tier): Create a regional Redis database and copy `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`.
2. **Ably** (free tier): Create an app and copy `ABLY_API_KEY`.
3. **Google Gemini API** (free tier where available): Generate an API key in Google AI Studio (`GEMINI_API_KEY`) and set `GEMINI_MODEL=gemini-2.5-flash`.
4. **Vercel Hobby** (free for eligible non-commercial personal projects).

## Vercel Deployment

1. Push the repository to GitHub (verify `.env` and `ml/models/` are git-ignored).
2. Import the repository into Vercel — `vercel.json` is already configured to:
   - Run `npm run build` and serve `apps/web/dist`.
   - Route `/api/*` to the serverless Express entrypoint `api/index.ts`.
   - Apply strict CSP and security headers.
3. Configure Environment Variables in Vercel Project Settings:
   - `NODE_ENV=production`
   - `APP_ORIGIN=https://<your-domain>.vercel.app`
   - `TRUST_PROXY=true`
   - `SESSION_SIGNING_SECRET=<random 32+ byte base64url string>`
   - `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`
   - `ABLY_API_KEY`
   - `GEMINI_API_KEY`, `GEMINI_MODEL`
   - Optional: `ML_INFERENCE_URL` (recommended for INT8 DistilBERT if bundle/RAM exceeds Vercel Hobby limits) or `ML_MODEL_PATH`
   - `ML_CONFIDENCE_THRESHOLD=0.82`
   - `ROOM_TTL_SECONDS=1800`
4. Verify deployment: `GET https://<your-domain>.vercel.app/api/health`.

## Cost & Quota Summary

| Service | Free Tier Characteristics | Watchouts / Limits |
| --- | --- | --- |
| **Vercel Hobby** | Static hosting + serverless functions for personal/non-commercial use | Function size/memory/duration caps (`1024MB`, `30s` max); cold starts. Keep DistilBERT INT8 external if bundle exceeds ~250MB unzipped limit. |
| **Upstash Redis** | Free serverless Redis tier (command/storage capped) | Polling fallback increases command count; prefer Ably live mode so Redis stays minimal. |
| **Ably** | Free tier message & connection quota | Room channels stay small (~5–8 events per session). Verify current monthly limits in Ably dashboard. |
| **Google Gemini API** | Free tier available on selected models/regions | Rate-limited (RPM/RPD); check AI Studio privacy terms & free-tier data usage policy before sending sensitive text. |
| **Google Colab** | Free T4 GPU quota for ML training | Sessions disconnect when idle; save checkpoints regularly. |

> Recurring cost target is **₹0** for small-scale, non-commercial use. No paid subscriptions, n8n, MongoDB, or analytics services are used.
