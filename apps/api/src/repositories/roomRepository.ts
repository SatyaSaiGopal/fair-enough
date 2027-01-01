import { Redis } from '@upstash/redis';
import type {
  ParticipantSlot,
  RoomState,
  VerdictRecord,
} from '@fair-enough/shared';
import type { AppConfig } from '../config/env.js';

export interface StoredParticipant {
  id: string;
  slot: ParticipantSlot;
  displayName: string;
  joinedAt: string;
  connected: boolean;
  submittedAt: string | null;
  idempotencyKey: string | null;
}

export interface StoredRoom {
  id: string;
  code: string;
  state: RoomState;
  participants: {
    A: StoredParticipant;
    B: StoredParticipant | null;
  };
  arguments: {
    A: string | null;
    B: string | null;
  };
  verdict: VerdictRecord | null;
  errorMessage: string | null;
  processingLockId: string | null;
  processingLockExpiresAt: number | null;
  attempts: number;
  createdAt: string;
  expiresAt: string;
}

export type JoinResult =
  | { ok: true; room: StoredRoom; slot: 'B'; participantId: string }
  | { ok: false; reason: 'NOT_FOUND' | 'EXPIRED' | 'ROOM_FULL' };

export type SubmitResult =
  | { ok: true; room: StoredRoom; duplicate: boolean; bothSubmitted: boolean }
  | {
      ok: false;
      reason: 'NOT_FOUND' | 'EXPIRED' | 'FORBIDDEN' | 'INVALID_STATE' | 'ALREADY_SUBMITTED';
    };

export type ClaimResult =
  | { ok: true; room: StoredRoom; lockId: string }
  | { ok: false; reason: 'NOT_FOUND' | 'ALREADY_CLAIMED' | 'NOT_READY' | 'VERDICT_EXISTS' };

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetSeconds: number;
}

export interface RoomRepository {
  readonly mode: 'upstash-redis' | 'in-memory-fallback';
  createRoom(room: StoredRoom, ttlSeconds: number): Promise<boolean>;
  getRoomByCode(code: string): Promise<StoredRoom | null>;
  joinRoomAtomic(
    code: string,
    participantB: StoredParticipant,
    nowMs: number
  ): Promise<JoinResult>;
  submitArgumentAtomic(
    code: string,
    slot: ParticipantSlot,
    participantId: string,
    argumentText: string,
    idempotencyKey: string | null,
    nowIso: string
  ): Promise<SubmitResult>;
  claimVerdictJobAtomic(
    code: string,
    lockId: string,
    lockTtlMs: number,
    nowMs: number,
    allowRetryFromError?: boolean
  ): Promise<ClaimResult>;
  saveVerdictAtomic(
    code: string,
    lockId: string,
    verdict: VerdictRecord
  ): Promise<StoredRoom | null>;
  markVerdictErrorAtomic(
    code: string,
    lockId: string,
    errorMessage: string
  ): Promise<StoredRoom | null>;
  setParticipantConnection(
    code: string,
    slot: ParticipantSlot,
    connected: boolean
  ): Promise<void>;
  checkRateLimit(
    key: string,
    limit: number,
    windowSeconds: number
  ): Promise<RateLimitResult>;
}

const roomKey = (code: string) => `fe:room:${code.toUpperCase()}`;
const rateKey = (key: string) => `fe:rl:${key}`;

/**
 * @upstash/redis enables automatic JSON deserialization by default, so values
 * returned from GET or Lua EVAL may arrive either as raw JSON strings or as
 * already-parsed JS objects. Normalize both cleanly.
 */
function parseJsonValue<T>(value: string | T): T {
  return typeof value === 'string' ? (JSON.parse(value) as T) : value;
}

/**
 * Redis Lua cjson strips `null` keys (or turns empty tables into `{}` / `[]`).
 * Always normalize decoded rooms so optional/nullable fields are strictly
 * `value | null` and never `undefined`.
 */
function normalizeStoredRoom(raw: Partial<StoredRoom>): StoredRoom {
  const argsRaw =
    raw.arguments && typeof raw.arguments === 'object' && !Array.isArray(raw.arguments)
      ? (raw.arguments as { A?: unknown; B?: unknown })
      : {};
  const partsRaw =
    raw.participants && typeof raw.participants === 'object' && !Array.isArray(raw.participants)
      ? (raw.participants as { A: StoredParticipant; B?: StoredParticipant | null })
      : ({} as { A: StoredParticipant; B?: StoredParticipant | null });

  const argA = typeof argsRaw.A === 'string' && argsRaw.A.length > 0 ? argsRaw.A : null;
  const argB = typeof argsRaw.B === 'string' && argsRaw.B.length > 0 ? argsRaw.B : null;

  return {
    id: String(raw.id ?? ''),
    code: String(raw.code ?? ''),
    state: (raw.state ?? 'WAITING_FOR_PARTICIPANT') as RoomState,
    participants: {
      A: {
        ...partsRaw.A,
        submittedAt: partsRaw.A?.submittedAt ?? null,
        idempotencyKey: partsRaw.A?.idempotencyKey ?? null,
      },
      B:
        partsRaw.B && typeof partsRaw.B === 'object'
          ? {
              ...partsRaw.B,
              submittedAt: partsRaw.B.submittedAt ?? null,
              idempotencyKey: partsRaw.B.idempotencyKey ?? null,
            }
          : null,
    },
    arguments: { A: argA, B: argB },
    verdict: raw.verdict ?? null,
    errorMessage: typeof raw.errorMessage === 'string' ? raw.errorMessage : null,
    processingLockId: typeof raw.processingLockId === 'string' ? raw.processingLockId : null,
    processingLockExpiresAt:
      typeof raw.processingLockExpiresAt === 'number' ? raw.processingLockExpiresAt : null,
    attempts: typeof raw.attempts === 'number' ? raw.attempts : 0,
    createdAt: String(raw.createdAt ?? ''),
    expiresAt: String(raw.expiresAt ?? ''),
  };
}

/**
 * Upstash Redis implementation using Lua scripts for atomic multi-step state
 * transitions, two-participant enforcement, duplicate submission prevention,
 * and expired processing-lock recovery.
 */
export class UpstashRedisRoomRepository implements RoomRepository {
  public readonly mode = 'upstash-redis' as const;
  private readonly redis: Redis;

  constructor(url: string, token: string) {
    this.redis = new Redis({ url, token });
  }

  async createRoom(room: StoredRoom, ttlSeconds: number): Promise<boolean> {
    const result = await this.redis.set(roomKey(room.code), JSON.stringify(room), {
      nx: true,
      ex: ttlSeconds,
    });
    return result === 'OK';
  }

  async getRoomByCode(code: string): Promise<StoredRoom | null> {
    const raw = await this.redis.get<string | StoredRoom>(roomKey(code));
    if (!raw) return null;
    const room = normalizeStoredRoom(parseJsonValue<StoredRoom>(raw));
    if (Date.parse(room.expiresAt) <= Date.now()) {
      return null;
    }
    return room;
  }

  async joinRoomAtomic(
    code: string,
    participantB: StoredParticipant,
    nowMs: number
  ): Promise<JoinResult> {
    const script = `
      local key = KEYS[1]
      local raw = redis.call('GET', key)
      if not raw then return {'ERR', 'NOT_FOUND'} end
      local room = cjson.decode(raw)
      if type(room.arguments) ~= 'table' then room.arguments = {} end
      if room.state == 'EXPIRED' then return {'ERR', 'EXPIRED'} end
      if room.participants.B ~= cjson.null and room.participants.B ~= nil then
        return {'ERR', 'ROOM_FULL'}
      end
      local pB = cjson.decode(ARGV[1])
      room.participants.B = pB
      room.state = 'WAITING_FOR_SUBMISSIONS'
      local ttl = redis.call('TTL', key)
      if ttl > 0 then
        redis.call('SET', key, cjson.encode(room), 'EX', ttl)
      else
        redis.call('SET', key, cjson.encode(room), 'EX', 1800)
      end
      return {'OK', cjson.encode(room)}
    `;
    const res = (await this.redis.eval(script, [roomKey(code)], [
      JSON.stringify(participantB),
      String(nowMs),
    ])) as [string, string | StoredRoom];

    if (res[0] === 'OK') {
      const room = normalizeStoredRoom(parseJsonValue<StoredRoom>(res[1]));
      return { ok: true, room, slot: 'B', participantId: participantB.id };
    }
    return {
      ok: false,
      reason: (res[1] as 'NOT_FOUND' | 'EXPIRED' | 'ROOM_FULL') || 'NOT_FOUND',
    };
  }

  async submitArgumentAtomic(
    code: string,
    slot: ParticipantSlot,
    participantId: string,
    argumentText: string,
    idempotencyKey: string | null,
    nowIso: string
  ): Promise<SubmitResult> {
    const script = `
      local key = KEYS[1]
      local raw = redis.call('GET', key)
      if not raw then return {'ERR', 'NOT_FOUND'} end
      local room = cjson.decode(raw)
      if type(room.arguments) ~= 'table' then room.arguments = {} end
      if room.state == 'EXPIRED' then return {'ERR', 'EXPIRED'} end
      local slot = ARGV[1]
      local pid = ARGV[2]
      local text = ARGV[3]
      local idem = ARGV[4]
      local nowIso = ARGV[5]

      local participant = room.participants[slot]
      if participant == nil or participant == cjson.null or participant.id ~= pid then
        return {'ERR', 'FORBIDDEN'}
      end

      if room.arguments[slot] ~= nil and room.arguments[slot] ~= cjson.null then
        if idem ~= '' and participant.idempotencyKey == idem then
          local both = (room.arguments.A ~= nil and room.arguments.A ~= cjson.null) and (room.arguments.B ~= nil and room.arguments.B ~= cjson.null)
          return {'DUP', cjson.encode(room), both and '1' or '0'}
        end
        return {'ERR', 'ALREADY_SUBMITTED'}
      end

      if room.state ~= 'WAITING_FOR_PARTICIPANT' and room.state ~= 'WAITING_FOR_SUBMISSIONS' then
        return {'ERR', 'INVALID_STATE'}
      end

      room.arguments[slot] = text
      participant.submittedAt = nowIso
      if idem ~= '' then
        participant.idempotencyKey = idem
      end
      room.participants[slot] = participant

      local both = (room.arguments.A ~= nil and room.arguments.A ~= cjson.null) and (room.arguments.B ~= nil and room.arguments.B ~= cjson.null)
      local ttl = redis.call('TTL', key)
      if ttl > 0 then
        redis.call('SET', key, cjson.encode(room), 'EX', ttl)
      else
        redis.call('SET', key, cjson.encode(room), 'EX', 1800)
      end
      return {'OK', cjson.encode(room), both and '1' or '0'}
    `;

    const res = (await this.redis.eval(script, [roomKey(code)], [
      slot,
      participantId,
      argumentText,
      idempotencyKey ?? '',
      nowIso,
    ])) as [string, string | StoredRoom, (string | number)?];

    if (res[0] === 'OK' || res[0] === 'DUP') {
      return {
        ok: true,
        room: normalizeStoredRoom(parseJsonValue<StoredRoom>(res[1])),
        duplicate: res[0] === 'DUP',
        bothSubmitted: String(res[2]) === '1',
      };
    }
    return {
      ok: false,
      reason:
        (res[1] as 'NOT_FOUND' | 'EXPIRED' | 'FORBIDDEN' | 'INVALID_STATE' | 'ALREADY_SUBMITTED') ||
        'INVALID_STATE',
    };
  }

  async claimVerdictJobAtomic(
    code: string,
    lockId: string,
    lockTtlMs: number,
    nowMs: number,
    allowRetryFromError = false
  ): Promise<ClaimResult> {
    const script = `
      local key = KEYS[1]
      local raw = redis.call('GET', key)
      if not raw then return {'ERR', 'NOT_FOUND'} end
      local room = cjson.decode(raw)
      if room.verdict ~= nil and room.verdict ~= cjson.null then
        return {'ERR', 'VERDICT_EXISTS'}
      end
      local hasA = room.arguments.A ~= nil and room.arguments.A ~= cjson.null
      local hasB = room.arguments.B ~= nil and room.arguments.B ~= cjson.null
      if not (hasA and hasB) then
        return {'ERR', 'NOT_READY'}
      end
      local lockId = ARGV[1]
      local lockExp = tonumber(ARGV[2])
      local nowMs = tonumber(ARGV[3])
      local allowRetry = ARGV[4] == '1'

      if room.state == 'RETRYABLE_ERROR' and not allowRetry then
        return {'ERR', 'NOT_READY'}
      end

      if room.state == 'PROCESSING' then
        local existingExp = tonumber(room.processingLockExpiresAt or 0)
        if existingExp > nowMs then
          return {'ERR', 'ALREADY_CLAIMED'}
        end
      end

      room.state = 'PROCESSING'
      room.processingLockId = lockId
      room.processingLockExpiresAt = lockExp
      room.errorMessage = cjson.null
      room.attempts = (room.attempts or 0) + 1

      local ttl = redis.call('TTL', key)
      if ttl > 0 then
        redis.call('SET', key, cjson.encode(room), 'EX', ttl)
      else
        redis.call('SET', key, cjson.encode(room), 'EX', 1800)
      end
      return {'OK', cjson.encode(room)}
    `;
    const res = (await this.redis.eval(script, [roomKey(code)], [
      lockId,
      String(nowMs + lockTtlMs),
      String(nowMs),
      allowRetryFromError ? '1' : '0',
    ])) as [string, string | StoredRoom];

    if (res[0] === 'OK') {
      return { ok: true, room: normalizeStoredRoom(parseJsonValue<StoredRoom>(res[1])), lockId };
    }
    return {
      ok: false,
      reason:
        (res[1] as 'NOT_FOUND' | 'ALREADY_CLAIMED' | 'NOT_READY' | 'VERDICT_EXISTS') ||
        'ALREADY_CLAIMED',
    };
  }

  async saveVerdictAtomic(
    code: string,
    lockId: string,
    verdict: VerdictRecord
  ): Promise<StoredRoom | null> {
    const script = `
      local key = KEYS[1]
      local raw = redis.call('GET', key)
      if not raw then return nil end
      local room = cjson.decode(raw)
      if room.processingLockId ~= ARGV[1] then return nil end
      room.verdict = cjson.decode(ARGV[2])
      room.state = 'VERDICT_READY'
      room.processingLockId = cjson.null
      room.processingLockExpiresAt = cjson.null
      room.errorMessage = cjson.null
      local ttl = redis.call('TTL', key)
      if ttl > 0 then
        redis.call('SET', key, cjson.encode(room), 'EX', ttl)
      else
        redis.call('SET', key, cjson.encode(room), 'EX', 1800)
      end
      return cjson.encode(room)
    `;
    const res = await this.redis.eval(script, [roomKey(code)], [lockId, JSON.stringify(verdict)]);
    return res ? normalizeStoredRoom(parseJsonValue<StoredRoom>(res as string | StoredRoom)) : null;
  }

  async markVerdictErrorAtomic(
    code: string,
    lockId: string,
    errorMessage: string
  ): Promise<StoredRoom | null> {
    const script = `
      local key = KEYS[1]
      local raw = redis.call('GET', key)
      if not raw then return nil end
      local room = cjson.decode(raw)
      if room.processingLockId ~= ARGV[1] then return nil end
      room.state = 'RETRYABLE_ERROR'
      room.processingLockId = cjson.null
      room.processingLockExpiresAt = cjson.null
      room.errorMessage = ARGV[2]
      local ttl = redis.call('TTL', key)
      if ttl > 0 then
        redis.call('SET', key, cjson.encode(room), 'EX', ttl)
      else
        redis.call('SET', key, cjson.encode(room), 'EX', 1800)
      end
      return cjson.encode(room)
    `;
    const res = await this.redis.eval(script, [roomKey(code)], [lockId, errorMessage]);
    return res ? normalizeStoredRoom(parseJsonValue<StoredRoom>(res as string | StoredRoom)) : null;
  }

  async setParticipantConnection(
    code: string,
    slot: ParticipantSlot,
    connected: boolean
  ): Promise<void> {
    const script = `
      local key = KEYS[1]
      local raw = redis.call('GET', key)
      if not raw then return nil end
      local room = cjson.decode(raw)
      local slot = ARGV[1]
      local conn = ARGV[2] == '1'
      if room.participants[slot] ~= nil and room.participants[slot] ~= cjson.null then
        room.participants[slot].connected = conn
        local ttl = redis.call('TTL', key)
        if ttl > 0 then
          redis.call('SET', key, cjson.encode(room), 'EX', ttl)
        end
      end
      return 'OK'
    `;
    await this.redis.eval(script, [roomKey(code)], [slot, connected ? '1' : '0']);
  }

  async checkRateLimit(
    key: string,
    limit: number,
    windowSeconds: number
  ): Promise<RateLimitResult> {
    const rk = rateKey(key);
    const script = `
      local count = redis.call('INCR', KEYS[1])
      if count == 1 then
        redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
      end
      local ttl = redis.call('TTL', KEYS[1])
      return {count, ttl}
    `;
    const [count, ttl] = (await this.redis.eval(script, [rk], [String(windowSeconds)])) as [
      number,
      number,
    ];
    return {
      allowed: count <= limit,
      remaining: Math.max(0, limit - count),
      resetSeconds: Math.max(1, ttl),
    };
  }
}

/**
 * In-memory atomic repository for local dev and automated tests when Upstash
 * Redis credentials are not configured. Preserves exact state-machine, TTL,
 * concurrency-lock, and rate-limit semantics within a single process.
 */
export class InMemoryRoomRepository implements RoomRepository {
  public readonly mode = 'in-memory-fallback' as const;
  private readonly rooms = new Map<string, { data: StoredRoom; expiresAtMs: number }>();
  private readonly rateLimits = new Map<string, { count: number; expiresAtMs: number }>();

  private clone<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T;
  }

  private getValidEntry(code: string): { data: StoredRoom; expiresAtMs: number } | null {
    const upper = code.toUpperCase();
    const entry = this.rooms.get(upper);
    if (!entry) return null;
    if (entry.expiresAtMs <= Date.now()) {
      this.rooms.delete(upper);
      return null;
    }
    return entry;
  }

  async createRoom(room: StoredRoom, ttlSeconds: number): Promise<boolean> {
    const upper = room.code.toUpperCase();
    if (this.getValidEntry(upper)) return false;
    this.rooms.set(upper, {
      data: this.clone(room),
      expiresAtMs: Date.now() + ttlSeconds * 1000,
    });
    return true;
  }

  async getRoomByCode(code: string): Promise<StoredRoom | null> {
    const entry = this.getValidEntry(code);
    return entry ? this.clone(entry.data) : null;
  }

  async joinRoomAtomic(
    code: string,
    participantB: StoredParticipant,
    _nowMs: number
  ): Promise<JoinResult> {
    const entry = this.getValidEntry(code);
    if (!entry) return { ok: false, reason: 'NOT_FOUND' };
    if (entry.data.state === 'EXPIRED') return { ok: false, reason: 'EXPIRED' };
    if (entry.data.participants.B !== null) return { ok: false, reason: 'ROOM_FULL' };

    entry.data.participants.B = this.clone(participantB);
    entry.data.state = 'WAITING_FOR_SUBMISSIONS';
    return {
      ok: true,
      room: this.clone(entry.data),
      slot: 'B',
      participantId: participantB.id,
    };
  }

  async submitArgumentAtomic(
    code: string,
    slot: ParticipantSlot,
    participantId: string,
    argumentText: string,
    idempotencyKey: string | null,
    nowIso: string
  ): Promise<SubmitResult> {
    const entry = this.getValidEntry(code);
    if (!entry) return { ok: false, reason: 'NOT_FOUND' };
    const room = entry.data;
    if (room.state === 'EXPIRED') return { ok: false, reason: 'EXPIRED' };

    const participant = room.participants[slot];
    if (!participant || participant.id !== participantId) {
      return { ok: false, reason: 'FORBIDDEN' };
    }

    if (room.arguments[slot] !== null) {
      if (idempotencyKey && participant.idempotencyKey === idempotencyKey) {
        return {
          ok: true,
          room: this.clone(room),
          duplicate: true,
          bothSubmitted: room.arguments.A !== null && room.arguments.B !== null,
        };
      }
      return { ok: false, reason: 'ALREADY_SUBMITTED' };
    }

    if (room.state !== 'WAITING_FOR_PARTICIPANT' && room.state !== 'WAITING_FOR_SUBMISSIONS') {
      return { ok: false, reason: 'INVALID_STATE' };
    }

    room.arguments[slot] = argumentText;
    participant.submittedAt = nowIso;
    if (idempotencyKey) {
      participant.idempotencyKey = idempotencyKey;
    }

    return {
      ok: true,
      room: this.clone(room),
      duplicate: false,
      bothSubmitted: room.arguments.A !== null && room.arguments.B !== null,
    };
  }

  async claimVerdictJobAtomic(
    code: string,
    lockId: string,
    lockTtlMs: number,
    nowMs: number,
    allowRetryFromError = false
  ): Promise<ClaimResult> {
    const entry = this.getValidEntry(code);
    if (!entry) return { ok: false, reason: 'NOT_FOUND' };
    const room = entry.data;
    if (room.verdict !== null) return { ok: false, reason: 'VERDICT_EXISTS' };
    if (room.arguments.A === null || room.arguments.B === null) {
      return { ok: false, reason: 'NOT_READY' };
    }
    if (room.state === 'RETRYABLE_ERROR' && !allowRetryFromError) {
      return { ok: false, reason: 'NOT_READY' };
    }
    if (
      room.state === 'PROCESSING' &&
      room.processingLockExpiresAt !== null &&
      room.processingLockExpiresAt > nowMs
    ) {
      return { ok: false, reason: 'ALREADY_CLAIMED' };
    }

    room.state = 'PROCESSING';
    room.processingLockId = lockId;
    room.processingLockExpiresAt = nowMs + lockTtlMs;
    room.errorMessage = null;
    room.attempts += 1;
    return { ok: true, room: this.clone(room), lockId };
  }

  async saveVerdictAtomic(
    code: string,
    lockId: string,
    verdict: VerdictRecord
  ): Promise<StoredRoom | null> {
    const entry = this.getValidEntry(code);
    if (!entry || entry.data.processingLockId !== lockId) return null;
    entry.data.verdict = this.clone(verdict);
    entry.data.state = 'VERDICT_READY';
    entry.data.processingLockId = null;
    entry.data.processingLockExpiresAt = null;
    entry.data.errorMessage = null;
    return this.clone(entry.data);
  }

  async markVerdictErrorAtomic(
    code: string,
    lockId: string,
    errorMessage: string
  ): Promise<StoredRoom | null> {
    const entry = this.getValidEntry(code);
    if (!entry || entry.data.processingLockId !== lockId) return null;
    entry.data.state = 'RETRYABLE_ERROR';
    entry.data.processingLockId = null;
    entry.data.processingLockExpiresAt = null;
    entry.data.errorMessage = errorMessage;
    return this.clone(entry.data);
  }

  async setParticipantConnection(
    code: string,
    slot: ParticipantSlot,
    connected: boolean
  ): Promise<void> {
    const entry = this.getValidEntry(code);
    if (!entry) return;
    const p = entry.data.participants[slot];
    if (p) p.connected = connected;
  }

  async checkRateLimit(
    key: string,
    limit: number,
    windowSeconds: number
  ): Promise<RateLimitResult> {
    const now = Date.now();
    const existing = this.rateLimits.get(key);
    if (!existing || existing.expiresAtMs <= now) {
      this.rateLimits.set(key, {
        count: 1,
        expiresAtMs: now + windowSeconds * 1000,
      });
      return {
        allowed: true,
        remaining: Math.max(0, limit - 1),
        resetSeconds: windowSeconds,
      };
    }
    existing.count += 1;
    return {
      allowed: existing.count <= limit,
      remaining: Math.max(0, limit - existing.count),
      resetSeconds: Math.max(1, Math.ceil((existing.expiresAtMs - now) / 1000)),
    };
  }
}

export function createRoomRepository(config: AppConfig): RoomRepository {
  if (config.upstashRedisRestUrl && config.upstashRedisRestToken) {
    return new UpstashRedisRoomRepository(
      config.upstashRedisRestUrl,
      config.upstashRedisRestToken
    );
  }
  return new InMemoryRoomRepository();
}
