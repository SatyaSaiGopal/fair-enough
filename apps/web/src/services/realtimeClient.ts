import type { RealtimeEventPayload } from '@fair-enough/shared';
import { apiClient } from './apiClient';

export interface RealtimeSubscription {
  mode: 'ably' | 'polling';
  disconnect: () => void;
}

/**
 * Connects to room-scoped Ably channel using a short-lived server-issued token request.
 * Automatically falls back to lightweight polling when Ably is unconfigured or unavailable,
 * and always triggers state refresh on reconnect so missed events never break the room.
 */
export async function subscribeToRoom(
  roomCode: string,
  participantToken: string,
  onEvent: (event: RealtimeEventPayload) => void,
  onSyncNeeded: () => void,
  onConnectionChange: (connected: boolean) => void
): Promise<RealtimeSubscription> {
  let closed = false;
  let pollTimer: number | null = null;
  let ablyClient: import('@ably/pubsub-device').PubSubClient | null = null;

  const startPolling = (intervalMs = 2000) => {
    if (pollTimer !== null || closed) return;
    pollTimer = window.setInterval(() => {
      if (!closed) onSyncNeeded();
    }, intervalMs);
  };

  try {
    const tokenRes = await apiClient.getRealtimeToken(roomCode, participantToken);

    if (tokenRes.mode === 'ably' && tokenRes.tokenRequest) {
      const { createClient } = await import('@ably/pubsub-device');
      if (closed) {
        return { mode: 'ably', disconnect: () => {} };
      }

      ablyClient = createClient({
        authCallback: async (_tokenParams, callback) => {
          try {
            const refreshed = await apiClient.getRealtimeToken(roomCode, participantToken);
            if (!refreshed.tokenRequest) {
              callback('Ably token unavailable', null);
              return;
            }
            callback(null, refreshed.tokenRequest as import('@ably/pubsub-device').TokenRequest);
          } catch (err) {
            callback(err instanceof Error ? err.message : 'Auth error', null);
          }
        },
        closeOnUnload: true,
      });

      ablyClient.connection.on('connected', () => {
        onConnectionChange(true);
        onSyncNeeded(); // Reconcile authoritative state from Redis on connect/reconnect
      });
      ablyClient.connection.on('disconnected', () => {
        onConnectionChange(false);
      });
      ablyClient.connection.on('failed', () => {
        onConnectionChange(false);
        startPolling(2500);
      });

      const channel = ablyClient.channels.get(tokenRes.channel);
      await channel.subscribe((msg) => {
        if (closed) return;
        const payload = msg.data as RealtimeEventPayload | undefined;
        if (payload && typeof payload.event === 'string') {
          onEvent(payload);
        } else {
          onSyncNeeded();
        }
      });

      return {
        mode: 'ably',
        disconnect: () => {
          closed = true;
          if (pollTimer !== null) window.clearInterval(pollTimer);
          try {
            channel.unsubscribe();
            ablyClient?.close();
          } catch {
            // Ignore cleanup error
          }
        },
      };
    }
  } catch {
    // Graceful fallback to polling
  }

  onConnectionChange(true);
  startPolling(1800);

  return {
    mode: 'polling',
    disconnect: () => {
      closed = true;
      if (pollTimer !== null) window.clearInterval(pollTimer);
    },
  };
}
