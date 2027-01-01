import {
  AI_FALLBACK_DISCLOSURE,
  PRIVACY_NOTICE,
  sanitizeTextForDisplay,
  type CreateOrJoinRoomResponse,
  type ParticipantSlot,
  type PublicRoomState,
} from '@fair-enough/shared';
import type { AppConfig } from '../config/env.js';
import type { HybridEvaluator } from '../providers/types.js';
import type {
  RoomRepository,
  StoredRoom,
} from '../repositories/roomRepository.js';
import {
  generateRoomCode,
  generateSecureId,
  issueParticipantToken,
  type ParticipantTokenPayload,
} from '../utils/crypto.js';
import { Errors } from '../utils/errors.js';
import { getRoomChannelName, type RealtimeService } from './realtimeService.js';

export class RoomService {
  constructor(
    private readonly repo: RoomRepository,
    private readonly realtime: RealtimeService,
    private readonly evaluator: HybridEvaluator,
    private readonly config: AppConfig
  ) {}

  /**
   * Projects a stored room into the public client-safe shape.
   * CRITICAL PRIVACY GUARANTEE: NEVER exposes either participant's raw argument text!
   */
  public toPublicRoomState(room: StoredRoom, viewerSlot: ParticipantSlot): PublicRoomState {
    const hasArgA = typeof room.arguments?.A === 'string' && room.arguments.A.length > 0;
    const hasArgB = typeof room.arguments?.B === 'string' && room.arguments.B.length > 0;
    const yourSubmitted = viewerSlot === 'A' ? hasArgA : hasArgB;
    return {
      code: room.code,
      state: room.state,
      yourSlot: viewerSlot,
      participants: {
        A: {
          slot: 'A',
          joined: true,
          connected: Boolean(room.participants?.A?.connected),
          submitted: hasArgA,
          displayName: room.participants?.A?.displayName ?? 'Participant A',
        },
        B: {
          slot: 'B',
          joined: Boolean(room.participants?.B),
          connected: Boolean(room.participants?.B?.connected),
          submitted: hasArgB,
          displayName: room.participants?.B?.displayName ?? 'Participant B',
        },
      },
      yourArgumentSubmitted: yourSubmitted,
      verdictAvailable: room.state === 'VERDICT_READY' && Boolean(room.verdict),
      verdict: room.state === 'VERDICT_READY' ? (room.verdict ?? null) : null,
      errorMessage: room.state === 'RETRYABLE_ERROR' ? (room.errorMessage ?? null) : null,
      createdAt: room.createdAt,
      expiresAt: room.expiresAt,
      maxArgumentLength: this.config.maxArgumentLength,
      privacyNotice: PRIVACY_NOTICE,
      aiFallbackDisclosure: AI_FALLBACK_DISCLOSURE,
      realtime: {
        channel: getRoomChannelName(room.code),
        mode: this.realtime.mode === 'ably' ? 'ably' : 'polling',
      },
    };
  }

  async createRoom(displayName?: string): Promise<CreateOrJoinRoomResponse> {
    const now = Date.now();
    const createdAt = new Date(now).toISOString();
    const expiresAt = new Date(now + this.config.roomTtlSeconds * 1000).toISOString();
    const roomId = generateSecureId(16);
    const participantAId = generateSecureId(16);
    const safeName = displayName ? sanitizeTextForDisplay(displayName).slice(0, 32) : 'Participant A';

    let createdRoom: StoredRoom | null = null;
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = generateRoomCode();
      const candidate: StoredRoom = {
        id: roomId,
        code,
        state: 'WAITING_FOR_PARTICIPANT',
        participants: {
          A: {
            id: participantAId,
            slot: 'A',
            displayName: safeName || 'Participant A',
            joinedAt: createdAt,
            connected: true,
            submittedAt: null,
            idempotencyKey: null,
          },
          B: null,
        },
        arguments: { A: null, B: null },
        verdict: null,
        errorMessage: null,
        processingLockId: null,
        processingLockExpiresAt: null,
        attempts: 0,
        createdAt,
        expiresAt,
      };
      const ok = await this.repo.createRoom(candidate, this.config.roomTtlSeconds);
      if (ok) {
        createdRoom = candidate;
        break;
      }
    }

    if (!createdRoom) {
      throw Errors.serviceUnavailable('Could not allocate a unique room code. Please try again.');
    }

    const token = issueParticipantToken(
      {
        roomId: createdRoom.id,
        roomCode: createdRoom.code,
        participantId: participantAId,
        slot: 'A',
      },
      this.config.roomTtlSeconds,
      this.config.sessionSigningSecret
    );

    return {
      room: this.toPublicRoomState(createdRoom, 'A'),
      participantToken: token,
      sharePath: `/?join=${createdRoom.code}`,
    };
  }

  async joinRoom(code: string, displayName?: string): Promise<CreateOrJoinRoomResponse> {
    const normalizedCode = code.toUpperCase();
    const participantBId = generateSecureId(16);
    const safeName = displayName ? sanitizeTextForDisplay(displayName).slice(0, 32) : 'Participant B';

    const result = await this.repo.joinRoomAtomic(
      normalizedCode,
      {
        id: participantBId,
        slot: 'B',
        displayName: safeName || 'Participant B',
        joinedAt: new Date().toISOString(),
        connected: true,
        submittedAt: null,
        idempotencyKey: null,
      },
      Date.now()
    );

    if (!result.ok) {
      if (result.reason === 'NOT_FOUND') throw Errors.notFound();
      if (result.reason === 'EXPIRED') throw Errors.gone();
      throw Errors.conflict('This room already has two participants.', 'ROOM_FULL');
    }

    const remainingTtl = Math.max(
      60,
      Math.floor((Date.parse(result.room.expiresAt) - Date.now()) / 1000)
    );
    const token = issueParticipantToken(
      {
        roomId: result.room.id,
        roomCode: result.room.code,
        participantId: participantBId,
        slot: 'B',
      },
      remainingTtl,
      this.config.sessionSigningSecret
    );

    await this.realtime.publishEvent(
      result.room.code,
      'participant.joined',
      result.room.state,
      'B'
    );

    return {
      room: this.toPublicRoomState(result.room, 'B'),
      participantToken: token,
      sharePath: `/?join=${result.room.code}`,
    };
  }

  private assertMembership(room: StoredRoom | null, auth: ParticipantTokenPayload): StoredRoom {
    if (!room) throw Errors.notFound();
    if (room.state === 'EXPIRED' || Date.parse(room.expiresAt) <= Date.now()) {
      throw Errors.gone();
    }
    if (room.id !== auth.roomId) {
      throw Errors.forbidden();
    }
    const member = room.participants[auth.slot];
    if (!member || member.id !== auth.participantId) {
      throw Errors.forbidden();
    }
    return room;
  }

  async getRoomState(code: string, auth: ParticipantTokenPayload): Promise<PublicRoomState> {
    const normalizedCode = code.toUpperCase();
    const room = this.assertMembership(await this.repo.getRoomByCode(normalizedCode), auth);
    return this.toPublicRoomState(room, auth.slot);
  }

  async submitArgument(
    code: string,
    auth: ParticipantTokenPayload,
    rawArgument: string,
    idempotencyKey?: string
  ): Promise<PublicRoomState> {
    const normalizedCode = code.toUpperCase();
    const sanitized = sanitizeTextForDisplay(rawArgument);
    if (sanitized.length > this.config.maxArgumentLength) {
      throw Errors.badRequest(
        `Please keep your argument within ${this.config.maxArgumentLength} characters.`
      );
    }

    // Verify membership first before atomic write
    this.assertMembership(await this.repo.getRoomByCode(normalizedCode), auth);

    const submitRes = await this.repo.submitArgumentAtomic(
      normalizedCode,
      auth.slot,
      auth.participantId,
      sanitized,
      idempotencyKey ?? null,
      new Date().toISOString()
    );

    if (!submitRes.ok) {
      if (submitRes.reason === 'NOT_FOUND') throw Errors.notFound();
      if (submitRes.reason === 'EXPIRED') throw Errors.gone();
      if (submitRes.reason === 'FORBIDDEN') throw Errors.forbidden();
      if (submitRes.reason === 'ALREADY_SUBMITTED') {
        throw Errors.conflict('You have already submitted your perspective.', 'ALREADY_SUBMITTED');
      }
      throw Errors.conflict('Submissions are currently closed for this room.', 'INVALID_STATE');
    }

    if (!submitRes.duplicate) {
      await this.realtime.publishEvent(
        normalizedCode,
        'argument.submitted',
        submitRes.room.state,
        auth.slot
      );
    }

    if (submitRes.bothSubmitted && submitRes.room.state !== 'VERDICT_READY') {
      await this.tryGenerateVerdict(normalizedCode, false);
    }

    const refreshed = await this.repo.getRoomByCode(normalizedCode);
    if (!refreshed) throw Errors.gone();
    return this.toPublicRoomState(refreshed, auth.slot);
  }

  async getVerdict(code: string, auth: ParticipantTokenPayload): Promise<PublicRoomState> {
    const normalizedCode = code.toUpperCase();
    const room = this.assertMembership(await this.repo.getRoomByCode(normalizedCode), auth);

    // Recovery: if both submitted and lock expired, re-claim automatically
    const hasA = typeof room.arguments?.A === 'string' && room.arguments.A.length > 0;
    const hasB = typeof room.arguments?.B === 'string' && room.arguments.B.length > 0;
    if (
      hasA &&
      hasB &&
      room.state === 'PROCESSING' &&
      (room.processingLockExpiresAt == null || room.processingLockExpiresAt <= Date.now())
    ) {
      await this.tryGenerateVerdict(normalizedCode, false);
      const updated = await this.repo.getRoomByCode(normalizedCode);
      if (updated) return this.toPublicRoomState(updated, auth.slot);
    }

    return this.toPublicRoomState(room, auth.slot);
  }

  async retryVerdict(code: string, auth: ParticipantTokenPayload): Promise<PublicRoomState> {
    const normalizedCode = code.toUpperCase();
    const room = this.assertMembership(await this.repo.getRoomByCode(normalizedCode), auth);

    if (room.state === 'VERDICT_READY') {
      return this.toPublicRoomState(room, auth.slot);
    }
    if (!room.arguments?.A || !room.arguments?.B) {
      throw Errors.conflict('Both perspectives must be submitted before requesting a verdict.');
    }

    await this.tryGenerateVerdict(normalizedCode, true);
    const updated = await this.repo.getRoomByCode(normalizedCode);
    if (!updated) throw Errors.gone();
    return this.toPublicRoomState(updated, auth.slot);
  }

  private async tryGenerateVerdict(code: string, allowRetryFromError: boolean): Promise<void> {
    const lockId = generateSecureId(12);
    const claim = await this.repo.claimVerdictJobAtomic(
      code,
      lockId,
      this.config.processingLockTtlSeconds * 1000,
      Date.now(),
      allowRetryFromError
    );
    if (!claim.ok) {
      // Another concurrent request owns the lock or verdict already exists.
      return;
    }

    await this.realtime.publishEvent(code, 'verdict.processing', 'PROCESSING');

    const argA = claim.room.arguments.A!;
    const argB = claim.room.arguments.B!;

    try {
      const verdict = await this.evaluator.evaluate(argA, argB);
      const saved = await this.repo.saveVerdictAtomic(code, lockId, verdict);
      if (saved) {
        await this.realtime.publishEvent(code, 'verdict.ready', 'VERDICT_READY');
      }
    } catch (err) {
      const safeMessage =
        err instanceof Error && err.message.length < 160
          ? err.message
          : 'Our courtroom AI is temporarily busy. Please tap retry in a moment.';
      console.error(
        JSON.stringify({
          level: 'error',
          msg: 'verdict_generation_failed',
          roomCode: code,
          errName: err instanceof Error ? err.name : 'UnknownError',
        })
      );
      const failed = await this.repo.markVerdictErrorAtomic(code, lockId, safeMessage);
      if (failed) {
        await this.realtime.publishEvent(code, 'verdict.failed', 'RETRYABLE_ERROR');
      }
    }
  }

  async createRealtimeToken(code: string, auth: ParticipantTokenPayload) {
    const normalizedCode = code.toUpperCase();
    this.assertMembership(await this.repo.getRoomByCode(normalizedCode), auth);
    return this.realtime.createTokenRequest(normalizedCode, auth.participantId, auth.slot);
  }
}
