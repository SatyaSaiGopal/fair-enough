import { useState } from 'react';
import {
  ArrowLeft,
  Copy,
  Check,
  Share2,
  RefreshCw,
  AlertTriangle,
  Gavel,
  ShieldCheck,
} from 'lucide-react';
import type { PublicRoomState } from '@fair-enough/shared';
import { LaurelWreath } from '../components/Emblems';
import { ParticipantPanel } from '../components/ParticipantPanel';
import { VerdictReveal } from '../components/VerdictReveal';

interface RoomPageProps {
  room: PublicRoomState;
  draft: string;
  submitting: boolean;
  retrying: boolean;
  verdictPanelVisible: boolean;
  connectionOk: boolean;
  actionError: string | null;
  onDraftChange: (value: string) => void;
  onSubmitArgument: () => void;
  onRetryVerdict: () => void;
  onLeaveRoom: () => void;
  onNewRoom: () => void;
}

export function RoomPage({
  room,
  draft,
  submitting,
  retrying,
  verdictPanelVisible,
  connectionOk,
  actionError,
  onDraftChange,
  onSubmitArgument,
  onRetryVerdict,
  onLeaveRoom,
  onNewRoom,
}: RoomPageProps) {
  const [copied, setCopied] = useState(false);

  const shareUrl = `${window.location.origin}/?join=${room.code}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(room.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback prompt if clipboard API blocked
      window.prompt('Copy your room code:', room.code);
    }
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Fair Enough — 3D Courtroom',
          text: `Join my Fair Enough courtroom with code ${room.code}.`,
          url: shareUrl,
        });
        return;
      } catch {
        // User canceled share sheet; fall through silently
        return;
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt('Copy invitation link:', shareUrl);
    }
  };

  const isProcessing = room.state === 'PROCESSING';
  const isVerdictReady = room.state === 'VERDICT_READY' && room.verdict !== null;
  const isError = room.state === 'RETRYABLE_ERROR';
  const aSubmitted = room.participants.A.submitted;
  const bSubmitted = room.participants.B.submitted;

  return (
    <main className="relative z-10 min-h-[100dvh] flex flex-col px-4 py-4 sm:px-6 sm:py-6">
      {/* Compact Header */}
      <header className="mx-auto w-full max-w-5xl flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onLeaveRoom}
          className="btn-glass inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs text-stone-200"
          aria-label="Back to landing page"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Exit</span>
        </button>

        <div className="flex items-center gap-2">
          <LaurelWreath side="left" className="w-4 h-7 hidden sm:block" />
          <span className="gold-text font-serif text-xl sm:text-2xl font-semibold tracking-wide">
            Fair Enough
          </span>
          <LaurelWreath side="right" className="w-4 h-7 hidden sm:block" />
        </div>

        <div
          className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-black/45 px-3 py-1.5 text-[11px] text-stone-300 backdrop-blur-md"
          title={room.realtime.mode === 'ably' ? 'Live via Ably' : 'Live sync active'}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              connectionOk
                ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
                : 'bg-amber-400 animate-pulse'
            }`}
          />
          <span className="hidden sm:inline">{connectionOk ? 'Live' : 'Syncing'}</span>
        </div>
      </header>

      {/* Room Code Pill */}
      <div className="mx-auto mt-4 sm:mt-5 flex flex-col items-center">
        <div className="glass-surface inline-flex items-center gap-3 sm:gap-4 rounded-2xl px-4 py-2.5 sm:px-5">
          <button
            type="button"
            onClick={handleCopy}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-gold-400/35 bg-black/40 text-gold-200 hover:bg-gold-400/15 transition-colors"
            aria-label="Copy room code"
            title="Copy room code"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4" />}
          </button>

          <div className="text-center">
            <div className="text-[10px] uppercase tracking-[0.22em] text-stone-400">
              Room Code
            </div>
            <div
              data-testid="room-code-value"
              className="font-serif text-2xl sm:text-3xl font-semibold tracking-[0.22em] text-gold-100 leading-tight"
            >
              {room.code}
            </div>
          </div>

          <button
            type="button"
            onClick={handleShare}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-gold-400/35 bg-black/40 text-gold-200 hover:bg-gold-400/15 transition-colors"
            aria-label="Share room link"
            title="Share invitation link"
          >
            <Share2 className="w-4 h-4" />
          </button>
        </div>
        {copied && (
          <span className="mt-1.5 text-[11px] text-emerald-300">Copied to clipboard</span>
        )}
      </div>

      {/* Main Courtroom Content */}
      <div className="mx-auto mt-5 sm:mt-7 w-full max-w-5xl flex-1 flex flex-col justify-center gap-5">
        {isVerdictReady && room.verdict ? (
          <VerdictReveal
            verdict={room.verdict}
            visible={verdictPanelVisible}
            onNewRoom={onNewRoom}
          />
        ) : (
          <>
            {/* Opposing Participant Sides */}
            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-4 items-stretch">
              <ParticipantPanel
                participant={room.participants.A}
                isYou={room.yourSlot === 'A'}
                draft={room.yourSlot === 'A' ? draft : ''}
                maxLength={room.maxArgumentLength}
                submitting={submitting}
                roomLocked={isProcessing || isVerdictReady}
                onDraftChange={onDraftChange}
                onSubmit={onSubmitArgument}
              />

              {/* Centered VS Badge */}
              <div className="flex items-center justify-center py-0.5 md:py-0">
                <div className="flex h-11 w-11 items-center justify-center rounded-full border border-gold-400/55 bg-[#1c140e]/90 font-serif text-xs font-semibold tracking-widest text-gold-200 shadow-goldGlow">
                  VS
                </div>
              </div>

              <ParticipantPanel
                participant={room.participants.B}
                isYou={room.yourSlot === 'B'}
                draft={room.yourSlot === 'B' ? draft : ''}
                maxLength={room.maxArgumentLength}
                submitting={submitting}
                roomLocked={isProcessing || isVerdictReady}
                onDraftChange={onDraftChange}
                onSubmit={onSubmitArgument}
              />
            </div>

            {/* Status / Deliberation / Error Bar */}
            {isProcessing && (
              <div
                className="mx-auto w-full max-w-md glass-surface rounded-2xl px-6 py-4 text-center"
                role="status"
                aria-live="polite"
              >
                <div className="flex items-center justify-center gap-2 mb-2">
                  {[0, 1, 2, 3, 4].map((i) => (
                    <span
                      key={i}
                      className="h-2.5 w-2.5 rounded-full bg-gold-300 animate-pulse-soft"
                      style={{ animationDelay: `${i * 0.16}s` }}
                    />
                  ))}
                </div>
                <div className="flex items-center justify-center gap-2 font-serif text-lg text-gold-100">
                  <Gavel className="w-4 h-4 text-gold-300" />
                  <span>Deliberating...</span>
                </div>
                <p className="mt-1 text-xs text-stone-400">
                  Evaluating both perspectives impartially.
                </p>
              </div>
            )}

            {isError && (
              <div
                className="mx-auto w-full max-w-md rounded-2xl border border-amber-400/45 bg-[#231910]/90 backdrop-blur-md px-5 py-4 text-center"
                role="alert"
              >
                <AlertTriangle className="w-6 h-6 text-amber-300 mx-auto mb-1.5" />
                <p className="font-serif text-base text-amber-100">
                  {room.errorMessage ?? 'Unable to generate a verdict right now.'}
                </p>
                <button
                  type="button"
                  onClick={onRetryVerdict}
                  disabled={retrying}
                  className="btn-gold mt-3 inline-flex items-center gap-2 rounded-xl px-5 py-2 text-xs font-medium text-gold-100 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`} />
                  <span>{retrying ? 'Retrying...' : 'Retry Verdict'}</span>
                </button>
              </div>
            )}

            {actionError && !isError && (
              <div
                role="alert"
                className="mx-auto max-w-md rounded-xl border border-red-400/40 bg-red-950/70 px-4 py-2.5 text-center text-xs text-red-100"
              >
                {actionError}
              </div>
            )}

            {/* Step Tracker */}
            <div className="mx-auto w-full max-w-sm flex items-center justify-between pt-1">
              <div className="flex flex-col items-center gap-1">
                <div
                  className={`flex h-7 w-7 items-center justify-center rounded-full border text-xs ${
                    aSubmitted
                      ? 'border-gold-300 bg-gold-400/25 text-gold-100'
                      : 'border-stone-500/50 bg-black/45 text-stone-400'
                  }`}
                >
                  {aSubmitted ? <Check className="w-3.5 h-3.5" /> : 'A'}
                </div>
                <span className="text-[11px] text-stone-300">
                  {aSubmitted ? 'A Submitted' : 'A Waiting'}
                </span>
              </div>

              <div className="h-px flex-1 mx-2 bg-gradient-to-r from-gold-400/40 via-stone-600/50 to-gold-400/40" />

              <div className="flex flex-col items-center gap-1">
                <div
                  className={`flex h-7 w-7 items-center justify-center rounded-full border text-xs ${
                    bSubmitted
                      ? 'border-gold-300 bg-gold-400/25 text-gold-100'
                      : 'border-stone-500/50 bg-black/45 text-stone-400'
                  }`}
                >
                  {bSubmitted ? <Check className="w-3.5 h-3.5" /> : 'B'}
                </div>
                <span className="text-[11px] text-stone-300">
                  {bSubmitted ? 'B Submitted' : room.participants.B.joined ? 'B Waiting' : 'B Open'}
                </span>
              </div>

              <div className="h-px flex-1 mx-2 bg-gradient-to-r from-stone-600/50 to-gold-400/40" />

              <div className="flex flex-col items-center gap-1">
                <div
                  className={`flex h-7 w-7 items-center justify-center rounded-full border text-xs ${
                    isProcessing
                      ? 'border-gold-300 bg-gold-400/20 text-gold-200'
                      : 'border-stone-500/50 bg-black/45 text-stone-400'
                  }`}
                >
                  <Gavel className="w-3.5 h-3.5" />
                </div>
                <span className="text-[11px] text-stone-300">Verdict</span>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Privacy & AI Fallback Disclosure Footer */}
      <footer className="mx-auto mt-4 max-w-2xl text-center text-[11px] text-stone-200/85 drop-shadow space-y-0.5">
        <p className="inline-flex items-center justify-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-gold-300 shrink-0" />
          <span>{room.privacyNotice}</span>
        </p>
        <p className="text-stone-300/80">{room.aiFallbackDisclosure}</p>
      </footer>
    </main>
  );
}
