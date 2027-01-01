import { z } from 'zod';
import crypto from 'node:crypto';
import dotenv from 'dotenv';

dotenv.config();

const rawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  APP_ORIGIN: z.string().default('http://localhost:5173'),
  TRUST_PROXY: z
    .string()
    .optional()
    .transform((v) => v === 'true' || v === '1'),
  SESSION_SIGNING_SECRET: z.string().optional(),
  UPSTASH_REDIS_REST_URL: z.string().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
  ABLY_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default('gemini-2.5-flash'),
  ML_MODEL_PATH: z.string().optional(),
  ML_INFERENCE_URL: z.string().optional(),
  ML_INFERENCE_API_KEY: z.string().optional(),
  ML_CONFIDENCE_THRESHOLD: z.coerce.number().min(0.5).max(0.999).default(0.82),
  ML_TIMEOUT_MS: z.coerce.number().int().min(200).max(15000).default(4000),
  ROOM_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(1800),
  PROCESSING_LOCK_TTL_SECONDS: z.coerce.number().int().min(5).max(300).default(30),
  MAX_ARGUMENT_LENGTH: z.coerce.number().int().min(100).max(2000).default(500),
  RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().min(10).max(3600).default(60),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().min(5).max(1000).default(60),
  RATE_LIMIT_JOIN_MAX_ATTEMPTS: z.coerce.number().int().min(3).max(100).default(12),
});

export interface AppConfig {
  nodeEnv: 'development' | 'production' | 'test';
  port: number;
  allowedOrigins: string[];
  trustProxy: boolean;
  sessionSigningSecret: string;
  upstashRedisRestUrl: string | null;
  upstashRedisRestToken: string | null;
  ablyApiKey: string | null;
  geminiApiKey: string | null;
  geminiModel: string;
  mlModelPath: string | null;
  mlInferenceUrl: string | null;
  mlInferenceApiKey: string | null;
  mlConfidenceThreshold: number;
  mlTimeoutMs: number;
  roomTtlSeconds: number;
  processingLockTtlSeconds: number;
  maxArgumentLength: number;
  rateLimitWindowSeconds: number;
  rateLimitMaxRequests: number;
  rateLimitJoinMaxAttempts: number;
}

const cleanOptional = (v?: string): string | null => {
  const trimmed = v?.trim();
  return trimmed ? trimmed : null;
};

// Ephemeral fallback secret for local dev / tests when SESSION_SIGNING_SECRET is unset
const ephemeralDevSecret = crypto.randomBytes(32).toString('base64url');

export function loadConfig(overrides: Partial<NodeJS.ProcessEnv> = {}): AppConfig {
  const parsed = rawEnvSchema.parse({ ...process.env, ...overrides });

  const secret = cleanOptional(parsed.SESSION_SIGNING_SECRET);
  if (parsed.NODE_ENV === 'production' && (!secret || secret.length < 24)) {
    throw new Error(
      'SESSION_SIGNING_SECRET must be set to a cryptographically strong value (>= 24 chars) in production.'
    );
  }

  const allowedOrigins = parsed.APP_ORIGIN.split(',')
    .map((o) => o.trim().replace(/\/$/, ''))
    .filter(Boolean);

  for (const host of [
    process.env['VERCEL_URL'],
    process.env['VERCEL_BRANCH_URL'],
    process.env['VERCEL_PROJECT_PRODUCTION_URL'],
  ]) {
    if (host?.trim()) {
      const normalized = `https://${host.trim().replace(/^https?:\/\//, '').replace(/\/$/, '')}`;
      if (!allowedOrigins.includes(normalized)) {
        allowedOrigins.push(normalized);
      }
    }
  }

  return {
    nodeEnv: parsed.NODE_ENV,
    port: parsed.PORT,
    allowedOrigins,
    trustProxy: parsed.TRUST_PROXY,
    sessionSigningSecret: secret ?? ephemeralDevSecret,
    upstashRedisRestUrl: cleanOptional(parsed.UPSTASH_REDIS_REST_URL),
    upstashRedisRestToken: cleanOptional(parsed.UPSTASH_REDIS_REST_TOKEN),
    ablyApiKey: cleanOptional(parsed.ABLY_API_KEY),
    geminiApiKey: cleanOptional(parsed.GEMINI_API_KEY),
    geminiModel: parsed.GEMINI_MODEL.trim() || 'gemini-2.5-flash',
    mlModelPath: cleanOptional(parsed.ML_MODEL_PATH),
    mlInferenceUrl: cleanOptional(parsed.ML_INFERENCE_URL),
    mlInferenceApiKey: cleanOptional(parsed.ML_INFERENCE_API_KEY),
    mlConfidenceThreshold: parsed.ML_CONFIDENCE_THRESHOLD,
    mlTimeoutMs: parsed.ML_TIMEOUT_MS,
    roomTtlSeconds: parsed.ROOM_TTL_SECONDS,
    processingLockTtlSeconds: parsed.PROCESSING_LOCK_TTL_SECONDS,
    maxArgumentLength: parsed.MAX_ARGUMENT_LENGTH,
    rateLimitWindowSeconds: parsed.RATE_LIMIT_WINDOW_SECONDS,
    rateLimitMaxRequests: parsed.RATE_LIMIT_MAX_REQUESTS,
    rateLimitJoinMaxAttempts: parsed.RATE_LIMIT_JOIN_MAX_ATTEMPTS,
  };
}
