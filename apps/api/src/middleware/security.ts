import type { NextFunction, Request, Response } from 'express';
import { hashIdentifier, verifyParticipantToken, type ParticipantTokenPayload } from '../utils/crypto.js';
import { Errors, AppError } from '../utils/errors.js';
import type { RoomRepository } from '../repositories/roomRepository.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      participantAuth?: ParticipantTokenPayload;
    }
  }
}

export function createRateLimitMiddleware(
  repo: RoomRepository,
  secret: string,
  bucket: string,
  limit: number,
  windowSeconds: number
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const ip = req.ip || req.socket.remoteAddress || 'unknown';
      const hashedIp = hashIdentifier(`${bucket}:${ip}`, secret).slice(0, 24);
      const result = await repo.checkRateLimit(`${bucket}:${hashedIp}`, limit, windowSeconds);
      res.setHeader('X-RateLimit-Limit', String(limit));
      res.setHeader('X-RateLimit-Remaining', String(result.remaining));
      res.setHeader('X-RateLimit-Reset', String(result.resetSeconds));
      if (!result.allowed) {
        next(Errors.tooManyRequests('Too many requests from this network. Please wait a moment.'));
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function createAuthMiddleware(secret: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const header = req.header('authorization');
    if (!header || !header.startsWith('Bearer ')) {
      next(Errors.unauthorized('Missing participant credentials.'));
      return;
    }
    const token = header.slice('Bearer '.length).trim();
    const payload = verifyParticipantToken(token, secret);
    if (!payload) {
      next(Errors.unauthorized('Invalid or expired participant credentials.'));
      return;
    }
    if (req.params['code'] && payload.roomCode.toUpperCase() !== req.params['code'].toUpperCase()) {
      next(Errors.forbidden('Credentials do not match this room.'));
      return;
    }
    req.participantAuth = payload;
    next();
  };
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
      },
    });
    return;
  }

  // Handle malformed JSON body from express.json()
  if (
    typeof err === 'object' &&
    err !== null &&
    'type' in err &&
    (err as { type?: string }).type === 'entity.parse.failed'
  ) {
    res.status(400).json({
      error: {
        code: 'INVALID_JSON',
        message: 'Request body must be valid JSON.',
      },
    });
    return;
  }

  console.error(
    JSON.stringify({
      level: 'error',
      msg: 'unhandled_api_error',
      errName: err instanceof Error ? err.name : 'UnknownError',
    })
  );
  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong on our side. Please try again.',
    },
  });
}
