import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import {
  buildSubmitArgumentSchema,
  createRoomRequestSchema,
  joinRoomRequestSchema,
  realtimeTokenRequestSchema,
  roomCodeSchema,
  type HealthResponse,
} from '@fair-enough/shared';
import { loadConfig, type AppConfig } from './config/env.js';
import { createCustomMlProvider } from './providers/mlProvider.js';
import { createGeminiProvider } from './providers/geminiProvider.js';
import { DefaultHybridEvaluator } from './providers/hybridEvaluator.js';
import type { CustomMlProvider, GeminiProvider, HybridEvaluator } from './providers/types.js';
import { createRoomRepository, type RoomRepository } from './repositories/roomRepository.js';
import { createRealtimeService, type RealtimeService } from './services/realtimeService.js';
import { RoomService } from './services/roomService.js';
import {
  createAuthMiddleware,
  createRateLimitMiddleware,
  errorHandler,
} from './middleware/security.js';
import { Errors } from './utils/errors.js';

export interface AppDependencies {
  config?: AppConfig;
  repo?: RoomRepository;
  realtime?: RealtimeService;
  mlProvider?: CustomMlProvider;
  geminiProvider?: GeminiProvider;
  evaluator?: HybridEvaluator;
}

const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) => {
    void fn(req, res, next).catch(next);
  };

export function createApp(deps: AppDependencies = {}): {
  app: Express;
  config: AppConfig;
  repo: RoomRepository;
  realtime: RealtimeService;
  roomService: RoomService;
} {
  const config = deps.config ?? loadConfig();
  const repo = deps.repo ?? createRoomRepository(config);
  const realtime = deps.realtime ?? createRealtimeService(config);
  const mlProvider = deps.mlProvider ?? createCustomMlProvider(config);
  const geminiProvider = deps.geminiProvider ?? createGeminiProvider(config);
  const evaluator =
    deps.evaluator ??
    new DefaultHybridEvaluator(mlProvider, geminiProvider, {
      confidenceThreshold: config.mlConfidenceThreshold,
    });

  const roomService = new RoomService(repo, realtime, evaluator, config);

  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) {
    app.set('trust proxy', 1);
  }

  // Security headers
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'same-origin' },
      contentSecurityPolicy: false, // Frontend CSP configured at edge/hosting layer
    })
  );

  // Strict CORS: allow explicit configured origins plus exact same-origin requests
  app.use((req: Request, res: Response, next: NextFunction) => {
    const requestHost = req.header('x-forwarded-host')?.split(',')[0]?.trim() || req.header('host');
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        const clean = origin.replace(/\/$/, '');
        if (config.allowedOrigins.includes(clean)) {
          return callback(null, true);
        }
        try {
          if (requestHost && new URL(clean).host.toLowerCase() === requestHost.toLowerCase()) {
            return callback(null, true);
          }
        } catch {
          // Malformed Origin header falls through to rejection
        }
        return callback(Errors.forbidden('Origin not permitted by CORS policy.', 'CORS_FORBIDDEN'));
      },
      credentials: false,
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Idempotency-Key'],
      maxAge: 600,
    })(req, res, next);
  });

  // Body size limit prevents oversized payload attacks
  app.use(express.json({ limit: '16kb', strict: true }));

  const globalRateLimit = createRateLimitMiddleware(
    repo,
    config.sessionSigningSecret,
    'global',
    config.rateLimitMaxRequests,
    config.rateLimitWindowSeconds
  );
  const joinRateLimit = createRateLimitMiddleware(
    repo,
    config.sessionSigningSecret,
    'join',
    config.rateLimitJoinMaxAttempts,
    config.rateLimitWindowSeconds
  );
  const requireAuth = createAuthMiddleware(config.sessionSigningSecret);
  const submitSchema = buildSubmitArgumentSchema(config.maxArgumentLength);

  // ---- Health Check ----
  app.get('/api/health', (_req: Request, res: Response) => {
    const response: HealthResponse = {
      status:
        mlProvider.mode === 'unconfigured' && geminiProvider.mode === 'unconfigured'
          ? 'degraded'
          : 'ok',
      timestamp: new Date().toISOString(),
      services: {
        storage: repo.mode,
        realtime: realtime.mode,
        customMl: mlProvider.mode,
        gemini: geminiProvider.mode,
      },
      roomTtlSeconds: config.roomTtlSeconds,
      mlConfidenceThreshold: config.mlConfidenceThreshold,
    };
    res.status(200).json(response);
  });

  // Apply rate limiting to all mutable/protected API routes
  app.use('/api/rooms', globalRateLimit);
  app.use('/api/realtime', globalRateLimit);

  // ---- POST /api/rooms ----
  app.post(
    '/api/rooms',
    asyncHandler(async (req, res) => {
      const parsed = createRoomRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw Errors.badRequest(parsed.error.issues[0]?.message ?? 'Invalid request payload.');
      }
      const result = await roomService.createRoom(parsed.data.displayName);
      res.status(201).json(result);
    })
  );

  // ---- POST /api/rooms/join ----
  app.post(
    '/api/rooms/join',
    joinRateLimit,
    asyncHandler(async (req, res) => {
      const parsed = joinRoomRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw Errors.badRequest(parsed.error.issues[0]?.message ?? 'Invalid room code.');
      }
      const result = await roomService.joinRoom(parsed.data.code, parsed.data.displayName);
      res.status(200).json(result);
    })
  );

  // ---- GET /api/rooms/:code ----
  app.get(
    '/api/rooms/:code',
    requireAuth,
    asyncHandler(async (req, res) => {
      const codeParsed = roomCodeSchema.safeParse(req.params['code']);
      if (!codeParsed.success) throw Errors.badRequest('Invalid room code format.');
      const state = await roomService.getRoomState(codeParsed.data, req.participantAuth!);
      res.status(200).json({ room: state });
    })
  );

  // ---- POST /api/rooms/:code/submit ----
  app.post(
    '/api/rooms/:code/submit',
    requireAuth,
    asyncHandler(async (req, res) => {
      const codeParsed = roomCodeSchema.safeParse(req.params['code']);
      if (!codeParsed.success) throw Errors.badRequest('Invalid room code format.');

      const headerKey = req.header('x-idempotency-key');
      const bodyParsed = submitSchema.safeParse({
        ...(req.body ?? {}),
        idempotencyKey: req.body?.idempotencyKey ?? (headerKey ? headerKey : undefined),
      });
      if (!bodyParsed.success) {
        throw Errors.badRequest(bodyParsed.error.issues[0]?.message ?? 'Invalid argument submission.');
      }

      const state = await roomService.submitArgument(
        codeParsed.data,
        req.participantAuth!,
        bodyParsed.data.argument,
        bodyParsed.data.idempotencyKey
      );
      res.status(200).json({ room: state });
    })
  );

  // ---- GET /api/rooms/:code/verdict ----
  app.get(
    '/api/rooms/:code/verdict',
    requireAuth,
    asyncHandler(async (req, res) => {
      const codeParsed = roomCodeSchema.safeParse(req.params['code']);
      if (!codeParsed.success) throw Errors.badRequest('Invalid room code format.');
      const state = await roomService.getVerdict(codeParsed.data, req.participantAuth!);
      res.status(200).json({ room: state });
    })
  );

  // ---- POST /api/rooms/:code/retry ----
  app.post(
    '/api/rooms/:code/retry',
    requireAuth,
    asyncHandler(async (req, res) => {
      const codeParsed = roomCodeSchema.safeParse(req.params['code']);
      if (!codeParsed.success) throw Errors.badRequest('Invalid room code format.');
      const state = await roomService.retryVerdict(codeParsed.data, req.participantAuth!);
      res.status(200).json({ room: state });
    })
  );

  // ---- POST /api/realtime/token ----
  app.post(
    '/api/realtime/token',
    requireAuth,
    asyncHandler(async (req, res) => {
      const parsed = realtimeTokenRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw Errors.badRequest('Valid room code is required.');
      }
      if (parsed.data.code !== req.participantAuth!.roomCode.toUpperCase()) {
        throw Errors.forbidden('Credentials do not match the requested room channel.');
      }
      const tokenResponse = await roomService.createRealtimeToken(
        parsed.data.code,
        req.participantAuth!
      );
      res.status(200).json(tokenResponse);
    })
  );

  // 404 for unknown API routes
  app.use('/api/*', (_req, res) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'API endpoint not found.',
      },
    });
  });

  app.use(errorHandler);

  return { app, config, repo, realtime, roomService };
}
