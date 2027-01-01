import crypto from 'node:crypto';
import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  type ParticipantSlot,
} from '@fair-enough/shared';

export function generateRoomCode(length = ROOM_CODE_LENGTH): string {
  const bytes = crypto.randomBytes(length * 2);
  let code = '';
  for (let i = 0; i < bytes.length && code.length < length; i++) {
    const byte = bytes[i]!;
    // Rejection sampling avoids modulo bias across the 32-char alphabet
    if (byte < 224) {
      code += ROOM_CODE_ALPHABET[byte % ROOM_CODE_ALPHABET.length];
    }
  }
  if (code.length < length) {
    return generateRoomCode(length);
  }
  return code;
}

export function generateSecureId(bytes = 16): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function hashIdentifier(value: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(value).digest('hex');
}

export interface ParticipantTokenPayload {
  roomId: string;
  roomCode: string;
  participantId: string;
  slot: ParticipantSlot;
  iat: number;
  exp: number;
}

function base64UrlEncode(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

function signHmac(data: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(data).digest('base64url');
}

export function issueParticipantToken(
  payload: Omit<ParticipantTokenPayload, 'iat' | 'exp'>,
  ttlSeconds: number,
  secret: string
): string {
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: ParticipantTokenPayload = {
    ...payload,
    iat: now,
    exp: now + ttlSeconds,
  };
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'FE-PT' }));
  const body = base64UrlEncode(JSON.stringify(fullPayload));
  const signingInput = `${header}.${body}`;
  const signature = signHmac(signingInput, secret);
  return `${signingInput}.${signature}`;
}

export function verifyParticipantToken(
  token: string,
  secret: string
): ParticipantTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts as [string, string, string];
  if (!header || !body || !sig) return null;

  const expectedSig = signHmac(`${header}.${body}`, secret);
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsedHeader = JSON.parse(base64UrlDecode(header)) as { alg?: string; typ?: string };
    if (parsedHeader.alg !== 'HS256' || parsedHeader.typ !== 'FE-PT') return null;

    const payload = JSON.parse(base64UrlDecode(body)) as ParticipantTokenPayload;
    const now = Math.floor(Date.now() / 1000);
    if (
      typeof payload.roomId !== 'string' ||
      typeof payload.roomCode !== 'string' ||
      typeof payload.participantId !== 'string' ||
      (payload.slot !== 'A' && payload.slot !== 'B') ||
      typeof payload.exp !== 'number' ||
      payload.exp < now
    ) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}
