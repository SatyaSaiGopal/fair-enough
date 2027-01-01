import type {
  ApiErrorBody,
  CreateOrJoinRoomResponse,
  HealthResponse,
  PublicRoomState,
} from '@fair-enough/shared';

const BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '';

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

async function request<T>(
  path: string,
  options: RequestInit & { token?: string; idempotencyKey?: string } = {}
): Promise<T> {
  const { token, idempotencyKey, headers, ...rest } = options;
  const finalHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(headers as Record<string, string> | undefined),
  };
  if (token) {
    finalHeaders['Authorization'] = `Bearer ${token}`;
  }
  if (idempotencyKey) {
    finalHeaders['X-Idempotency-Key'] = idempotencyKey;
  }

  const res = await fetch(`${BASE_URL}${path}`, {
    ...rest,
    headers: finalHeaders,
  });

  const data = (await res.json().catch(() => null)) as T | ApiErrorBody | null;

  if (!res.ok) {
    const errBody = data as ApiErrorBody | null;
    throw new ApiRequestError(
      res.status,
      errBody?.error?.code ?? 'REQUEST_FAILED',
      errBody?.error?.message ?? 'Something went wrong. Please try again.'
    );
  }

  return data as T;
}

export interface RealtimeTokenApiResponse {
  mode: 'ably' | 'polling';
  channel: string;
  tokenRequest: unknown | null;
}

export const apiClient = {
  getHealth(): Promise<HealthResponse> {
    return request<HealthResponse>('/api/health');
  },

  createRoom(displayName?: string): Promise<CreateOrJoinRoomResponse> {
    return request<CreateOrJoinRoomResponse>('/api/rooms', {
      method: 'POST',
      body: JSON.stringify(displayName ? { displayName } : {}),
    });
  },

  joinRoom(code: string, displayName?: string): Promise<CreateOrJoinRoomResponse> {
    return request<CreateOrJoinRoomResponse>('/api/rooms/join', {
      method: 'POST',
      body: JSON.stringify({ code: code.trim().toUpperCase(), ...(displayName ? { displayName } : {}) }),
    });
  },

  getRoom(code: string, token: string): Promise<{ room: PublicRoomState }> {
    return request<{ room: PublicRoomState }>(`/api/rooms/${encodeURIComponent(code)}`, {
      token,
    });
  },

  submitArgument(
    code: string,
    token: string,
    argument: string,
    idempotencyKey: string
  ): Promise<{ room: PublicRoomState }> {
    return request<{ room: PublicRoomState }>(`/api/rooms/${encodeURIComponent(code)}/submit`, {
      method: 'POST',
      token,
      idempotencyKey,
      body: JSON.stringify({ argument, idempotencyKey }),
    });
  },

  getVerdict(code: string, token: string): Promise<{ room: PublicRoomState }> {
    return request<{ room: PublicRoomState }>(`/api/rooms/${encodeURIComponent(code)}/verdict`, {
      token,
    });
  },

  retryVerdict(code: string, token: string): Promise<{ room: PublicRoomState }> {
    return request<{ room: PublicRoomState }>(`/api/rooms/${encodeURIComponent(code)}/retry`, {
      method: 'POST',
      token,
    });
  },

  getRealtimeToken(code: string, token: string): Promise<RealtimeTokenApiResponse> {
    return request<RealtimeTokenApiResponse>('/api/realtime/token', {
      method: 'POST',
      token,
      body: JSON.stringify({ code }),
    });
  },
};
