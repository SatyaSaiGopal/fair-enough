import { createHttpClient, type PubSubHttpClient } from '@ably/pubsub-server';
import type {
  ParticipantSlot,
  RealtimeEventName,
  RealtimeEventPayload,
  RoomState,
} from '@fair-enough/shared';
import type { AppConfig } from '../config/env.js';

export function getRoomChannelName(roomCode: string): string {
  return `room:${roomCode.toUpperCase()}`;
}

export interface RealtimeTokenResponse {
  mode: 'ably' | 'polling';
  channel: string;
  tokenRequest: unknown | null;
}

export interface RealtimeService {
  readonly mode: 'ably' | 'polling-fallback';
  createTokenRequest(
    roomCode: string,
    participantId: string,
    slot: ParticipantSlot
  ): Promise<RealtimeTokenResponse>;
  publishEvent(
    roomCode: string,
    event: RealtimeEventName,
    state: RoomState,
    slot?: ParticipantSlot
  ): Promise<void>;
}

export class AblyRealtimeService implements RealtimeService {
  public readonly mode = 'ably' as const;
  private readonly rest: PubSubHttpClient;

  constructor(apiKey: string) {
    this.rest = createHttpClient({ key: apiKey });
  }

  async createTokenRequest(
    roomCode: string,
    participantId: string,
    slot: ParticipantSlot
  ): Promise<RealtimeTokenResponse> {
    const channel = getRoomChannelName(roomCode);
    // Short-lived, room-scoped subscribe & presence capability only (never publish arbitrary payloads!)
    const tokenRequest = await this.rest.auth.createTokenRequest({
      clientId: `${roomCode.toUpperCase()}-${slot}-${participantId.slice(0, 8)}`,
      ttl: 15 * 60 * 1000, // 15 minutes
      capability: JSON.stringify({
        [channel]: ['subscribe', 'presence'],
      }),
    });
    return {
      mode: 'ably',
      channel,
      tokenRequest,
    };
  }

  async publishEvent(
    roomCode: string,
    event: RealtimeEventName,
    state: RoomState,
    slot?: ParticipantSlot
  ): Promise<void> {
    const channelName = getRoomChannelName(roomCode);
    const payload: RealtimeEventPayload = {
      event,
      roomCode: roomCode.toUpperCase(),
      state,
      ...(slot ? { slot } : {}),
      timestamp: new Date().toISOString(),
    };
    try {
      const channel = this.rest.channels.get(channelName);
      await channel.publish(event, payload);
    } catch (err) {
      // Authoritative state lives in Redis; clients recover on reconnect/poll.
      // Never log raw arguments — only event metadata.
      console.warn(
        JSON.stringify({
          level: 'warn',
          msg: 'ably_publish_failed',
          event,
          roomCode: roomCode.toUpperCase(),
          err: err instanceof Error ? err.message : 'unknown_error',
        })
      );
    }
  }
}

export class PollingFallbackRealtimeService implements RealtimeService {
  public readonly mode = 'polling-fallback' as const;

  async createTokenRequest(
    roomCode: string,
    _participantId: string,
    _slot: ParticipantSlot
  ): Promise<RealtimeTokenResponse> {
    return {
      mode: 'polling',
      channel: getRoomChannelName(roomCode),
      tokenRequest: null,
    };
  }

  async publishEvent(): Promise<void> {
    // Clients poll GET /api/rooms/:code when Ably is not configured.
  }
}

export function createRealtimeService(config: AppConfig): RealtimeService {
  if (config.ablyApiKey) {
    return new AblyRealtimeService(config.ablyApiKey);
  }
  return new PollingFallbackRealtimeService();
}
