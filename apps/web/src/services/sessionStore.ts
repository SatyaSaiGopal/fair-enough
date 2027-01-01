export interface StoredSession {
  roomCode: string;
  participantToken: string;
}

const KEY_PREFIX = 'fe_session_';

export function saveRoomSession(roomCode: string, participantToken: string): void {
  try {
    sessionStorage.setItem(
      `${KEY_PREFIX}${roomCode.toUpperCase()}`,
      JSON.stringify({ roomCode: roomCode.toUpperCase(), participantToken })
    );
    sessionStorage.setItem('fe_last_room', roomCode.toUpperCase());
  } catch {
    // Ignore storage restriction errors
  }
}

export function loadRoomSession(roomCode: string): StoredSession | null {
  try {
    const raw = sessionStorage.getItem(`${KEY_PREFIX}${roomCode.toUpperCase()}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSession>;
    if (typeof parsed.roomCode === 'string' && typeof parsed.participantToken === 'string') {
      return { roomCode: parsed.roomCode, participantToken: parsed.participantToken };
    }
    return null;
  } catch {
    return null;
  }
}

export function clearRoomSession(roomCode: string): void {
  try {
    sessionStorage.removeItem(`${KEY_PREFIX}${roomCode.toUpperCase()}`);
    if (sessionStorage.getItem('fe_last_room') === roomCode.toUpperCase()) {
      sessionStorage.removeItem('fe_last_room');
    }
  } catch {
    // Ignore
  }
}
