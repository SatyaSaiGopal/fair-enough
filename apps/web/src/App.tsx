import { Component, Suspense, lazy, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { PublicRoomState } from '@fair-enough/shared';
import { apiClient, ApiRequestError } from './services/apiClient';
import { subscribeToRoom, type RealtimeSubscription } from './services/realtimeClient';
import { clearRoomSession, loadRoomSession, saveRoomSession } from './services/sessionStore';
import { useReducedMotion } from './hooks/useReducedMotion';
import { useWebGLCapabilities } from './hooks/useWebGLSupport';
import { WebGLFallback } from './components/WebGLFallback';
import { JoinRoomModal } from './components/JoinRoomModal';
import { LandingPage } from './pages/LandingPage';
import { RoomPage } from './pages/RoomPage';
import type { SceneMode } from './scenes/CourtroomScene';

const CourtroomCanvas = lazy(() => import('./scenes/CourtroomCanvas'));

class CanvasErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  override state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  override render() {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

export default function App() {
  const reducedMotion = useReducedMotion();
  const webgl = useWebGLCapabilities();

  const [introActive, setIntroActive] = useState<boolean>(!reducedMotion && webgl.supported);
  const [skipIntroSignal, setSkipIntroSignal] = useState(0);

  const [room, setRoom] = useState<PublicRoomState | null>(null);
  const [participantToken, setParticipantToken] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const makeIdempotencyKey = () =>
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const [idempotencyKey, setIdempotencyKey] = useState<string>(makeIdempotencyKey);

  const [joinOpen, setJoinOpen] = useState(false);
  const [joinInitialCode, setJoinInitialCode] = useState('');
  const [loadingCreate, setLoadingCreate] = useState(false);
  const [loadingJoin, setLoadingJoin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [landingError, setLandingError] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [connectionOk, setConnectionOk] = useState(true);
  const [verdictPanelVisible, setVerdictPanelVisible] = useState(false);

  const subRef = useRef<RealtimeSubscription | null>(null);
  const roomRef = useRef<PublicRoomState | null>(null);
  roomRef.current = room;

  // Handle ?join=XXXXXX invitation links gracefully
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const joinCode = params.get('join')?.trim().toUpperCase();
    if (!joinCode) return;

    const existing = loadRoomSession(joinCode);
    if (existing) {
      // Restore active session transparently
      apiClient
        .getRoom(existing.roomCode, existing.participantToken)
        .then((res) => {
          setParticipantToken(existing.participantToken);
          setRoom(res.room);
          setIntroActive(false);
          if (res.room.state === 'VERDICT_READY') setVerdictPanelVisible(true);
        })
        .catch(() => {
          clearRoomSession(joinCode);
          setJoinInitialCode(joinCode);
          setJoinOpen(true);
          setIntroActive(false);
        });
    } else {
      setJoinInitialCode(joinCode);
      setJoinOpen(true);
      setIntroActive(false);
    }
  }, []);

  // Safety fallback timer so intro never gets stuck if WebGL stalls
  useEffect(() => {
    if (!introActive) return;
    const t = window.setTimeout(() => setIntroActive(false), 3800);
    return () => window.clearTimeout(t);
  }, [introActive]);

  const handleIntroComplete = useCallback(() => {
    setIntroActive(false);
  }, []);

  const handleSkipIntro = useCallback(() => {
    setSkipIntroSignal((s) => s + 1);
    setIntroActive(false);
  }, []);

  const syncRoomState = useCallback(async (code: string, token: string) => {
    try {
      const current = roomRef.current;
      const res =
        current?.state === 'PROCESSING' || current?.state === 'RETRYABLE_ERROR'
          ? await apiClient.getVerdict(code, token)
          : await apiClient.getRoom(code, token);
      setRoom(res.room);
      if (res.room.state === 'VERDICT_READY') {
        setConnectionOk(true);
      }
    } catch (err) {
      if (err instanceof ApiRequestError && (err.status === 404 || err.status === 410)) {
        clearRoomSession(code);
        setActionError('This room has expired.');
        setRoom(null);
        setParticipantToken(null);
        setLandingError('Your previous room expired. Start a new one anytime.');
      }
    }
  }, []);

  // Manage Ably / polling subscription while in a room
  useEffect(() => {
    if (!room || !participantToken) {
      subRef.current?.disconnect();
      subRef.current = null;
      return;
    }

    let cancelled = false;
    const code = room.code;
    const token = participantToken;

    void subscribeToRoom(
      code,
      token,
      (event) => {
        if (event.event === 'room.expired') {
          clearRoomSession(code);
          setRoom(null);
          setParticipantToken(null);
          setLandingError('This room has expired.');
          return;
        }
        void syncRoomState(code, token);
      },
      () => {
        void syncRoomState(code, token);
      },
      (connected) => {
        if (!cancelled) setConnectionOk(connected);
      }
    ).then((sub) => {
      if (cancelled) {
        sub.disconnect();
      } else {
        subRef.current = sub;
      }
    });

    return () => {
      cancelled = true;
      subRef.current?.disconnect();
      subRef.current = null;
    };
    // Only re-subscribe when entering/leaving a specific room
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.code, participantToken]);

  // Show verdict card cleanly on reduced-motion / fallback mode right away
  useEffect(() => {
    if (room?.state === 'VERDICT_READY') {
      if (reducedMotion || !webgl.supported) {
        setVerdictPanelVisible(true);
      } else {
        // Fallback timeout in case onGavelStrike fires before mount
        const t = window.setTimeout(() => setVerdictPanelVisible(true), 850);
        return () => window.clearTimeout(t);
      }
    } else {
      setVerdictPanelVisible(false);
    }
  }, [room?.state, reducedMotion, webgl.supported]);

  const handleGavelStrike = useCallback(() => {
    setVerdictPanelVisible(true);
  }, []);

  const handleCreateRoom = async () => {
    setLandingError(null);
    setLoadingCreate(true);
    try {
      const res = await apiClient.createRoom();
      saveRoomSession(res.room.code, res.participantToken);
      setParticipantToken(res.participantToken);
      setRoom(res.room);
      setDraft('');
      setIdempotencyKey(makeIdempotencyKey());
      setActionError(null);
      window.history.replaceState({}, '', `/?join=${res.room.code}`);
    } catch (err) {
      setLandingError(err instanceof Error ? err.message : 'Unable to create a room.');
    } finally {
      setLoadingCreate(false);
    }
  };

  const handleJoinRoom = async (code: string, displayName?: string) => {
    setJoinError(null);
    setLoadingJoin(true);
    try {
      const res = await apiClient.joinRoom(code, displayName);
      saveRoomSession(res.room.code, res.participantToken);
      setParticipantToken(res.participantToken);
      setRoom(res.room);
      setDraft('');
      setIdempotencyKey(makeIdempotencyKey());
      setActionError(null);
      setJoinOpen(false);
      window.history.replaceState({}, '', `/?join=${res.room.code}`);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Could not join room.');
    } finally {
      setLoadingJoin(false);
    }
  };

  const handleSubmitArgument = async () => {
    if (!room || !participantToken || draft.trim().length < 10) return;
    setActionError(null);
    setSubmitting(true);
    try {
      const res = await apiClient.submitArgument(room.code, participantToken, draft, idempotencyKey);
      setRoom(res.room);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Submission failed. Please retry.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryVerdict = async () => {
    if (!room || !participantToken) return;
    setActionError(null);
    setRetrying(true);
    try {
      const res = await apiClient.retryVerdict(room.code, participantToken);
      setRoom(res.room);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Retry failed.');
    } finally {
      setRetrying(false);
    }
  };

  const handleLeaveRoom = () => {
    subRef.current?.disconnect();
    setRoom(null);
    setParticipantToken(null);
    setDraft('');
    setActionError(null);
    setLandingError(null);
    setVerdictPanelVisible(false);
    window.history.replaceState({}, '', '/');
  };

  const handleNewRoom = async () => {
    if (room) clearRoomSession(room.code);
    handleLeaveRoom();
    await handleCreateRoom();
  };

  // Derive 3D courtroom scene mode
  let sceneMode: SceneMode = 'landing';
  if (introActive) sceneMode = 'intro';
  else if (room?.state === 'VERDICT_READY') sceneMode = 'verdict';
  else if (room?.state === 'PROCESSING') sceneMode = 'deliberating';
  else if (room) sceneMode = 'room';

  return (
    <div className="relative isolate min-h-[100dvh] w-full overflow-x-hidden">
      {/* Lazy-loaded 3D Courtroom with WebGL fallback */}
      {webgl.supported ? (
        <CanvasErrorBoundary fallback={<WebGLFallback />}>
          <Suspense fallback={<WebGLFallback />}>
            <CourtroomCanvas
              mode={sceneMode}
              reducedMotion={reducedMotion}
              lowPower={webgl.lowPower}
              skipIntroSignal={skipIntroSignal}
              aSubmitted={room?.participants.A.submitted ?? false}
              bSubmitted={room?.participants.B.submitted ?? false}
              verdictLabel={room?.verdict?.label ?? null}
              onIntroComplete={handleIntroComplete}
              onGavelStrike={handleGavelStrike}
            />
          </Suspense>
        </CanvasErrorBoundary>
      ) : (
        <WebGLFallback />
      )}

      {room ? (
        <RoomPage
          room={room}
          draft={draft}
          submitting={submitting}
          retrying={retrying}
          verdictPanelVisible={verdictPanelVisible}
          connectionOk={connectionOk}
          actionError={actionError}
          onDraftChange={setDraft}
          onSubmitArgument={handleSubmitArgument}
          onRetryVerdict={handleRetryVerdict}
          onLeaveRoom={handleLeaveRoom}
          onNewRoom={handleNewRoom}
        />
      ) : (
        <LandingPage
          introActive={introActive}
          show2DCrest={!webgl.supported}
          creating={loadingCreate}
          error={landingError}
          onSkipIntro={handleSkipIntro}
          onCreateRoom={handleCreateRoom}
          onOpenJoin={() => {
            setJoinError(null);
            setJoinOpen(true);
          }}
        />
      )}

      <JoinRoomModal
        open={joinOpen}
        initialCode={joinInitialCode}
        loading={loadingJoin}
        error={joinError}
        onClose={() => setJoinOpen(false)}
        onSubmit={handleJoinRoom}
      />
    </div>
  );
}
