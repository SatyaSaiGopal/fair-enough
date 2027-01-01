import { Lock, Send, CheckCircle2, Clock, UserRound } from 'lucide-react';
import type { PublicParticipantStatus } from '@fair-enough/shared';

interface ParticipantPanelProps {
  participant: PublicParticipantStatus;
  isYou: boolean;
  draft: string;
  maxLength: number;
  submitting: boolean;
  roomLocked: boolean;
  onDraftChange: (value: string) => void;
  onSubmit: () => void;
}

export function ParticipantPanel({
  participant,
  isYou,
  draft,
  maxLength,
  submitting,
  roomLocked,
  onDraftChange,
  onSubmit,
}: ParticipantPanelProps) {
  const isSideA = participant.slot === 'A';
  const panelClass = isSideA ? 'panel-side-a' : 'panel-side-b';
  const accentText = isSideA ? 'text-[#9bc0e8]' : 'text-[#e5989d]';
  const badgeBg = isSideA
    ? 'bg-[#6e97c4]/15 border-[#6e97c4]/40 text-[#c5ddf5]'
    : 'bg-[#c26a6f]/15 border-[#c26a6f]/40 text-[#f2c5c8]';
  const canSubmit = isYou && !participant.submitted && !roomLocked && draft.trim().length >= 10;

  return (
    <section
      aria-label={`Participant ${participant.slot}`}
      className={`${panelClass} relative flex flex-col rounded-2xl p-4 sm:p-5 transition-all duration-300`}
    >
      {/* Top Status Row */}
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border ${badgeBg}`}
          >
            <UserRound className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <h2 className={`font-serif text-[15px] sm:text-lg leading-tight whitespace-nowrap ${accentText}`}>
                {participant.displayName}
              </h2>
              {isYou && (
                <span className="shrink-0 rounded-full border border-gold-400/45 bg-gold-400/15 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-gold-200 leading-none">
                  You
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-stone-300/85">
              <span
                className={`h-2 w-2 rounded-full ${
                  !participant.joined
                    ? 'bg-stone-500'
                    : participant.connected
                    ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]'
                    : 'bg-amber-400'
                }`}
              />
              <span>
                {!participant.joined
                  ? 'Waiting to join'
                  : participant.connected
                  ? `${participant.slot} Connected`
                  : 'Reconnecting'}
              </span>
            </div>
          </div>
        </div>

        {/* Submission chip */}
        {participant.submitted ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-950/55 px-2.5 py-1 text-[11px] font-medium text-emerald-200">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Submitted
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full border border-stone-500/40 bg-black/30 px-2.5 py-1 text-[11px] text-stone-300">
            <Clock className="w-3 h-3" />
            {participant.joined ? 'Pending' : 'Open'}
          </span>
        )}
      </div>

      {/* Private Argument Input or Sealed Status */}
      {isYou ? (
        participant.submitted ? (
          <div className="flex-1 min-h-[144px] flex flex-col items-center justify-center rounded-xl border border-emerald-400/25 bg-black/35 p-4 text-center">
            <Lock className="w-6 h-6 text-gold-300 mb-2" />
            <p className="font-serif text-base text-gold-100">Your perspective is sealed</p>
            <p className="mt-1 text-xs text-stone-400 max-w-[240px]">
              Kept private and never shown to the other side. Waiting for the verdict.
            </p>
          </div>
        ) : (
          <>
            <div className="relative flex-1">
              <label htmlFor={`argument-input-${participant.slot}`} className="sr-only">
                Your private argument
              </label>
              <textarea
                id={`argument-input-${participant.slot}`}
                rows={4}
                maxLength={maxLength}
                value={draft}
                onChange={(e) => onDraftChange(e.target.value)}
                disabled={submitting || roomLocked}
                placeholder="Share your perspective calmly and clearly (private)..."
                className="w-full h-36 resize-none rounded-xl border border-white/15 bg-black/45 px-3.5 py-3 text-sm leading-relaxed text-stone-100 placeholder:text-stone-500 focus:outline-none focus:border-gold-300/70 focus:ring-2 focus:ring-gold-400/15 disabled:opacity-50"
              />
              <div className="absolute bottom-2.5 right-3 flex items-center gap-2 text-[11px] text-stone-400">
                <Lock className="w-3 h-3 text-gold-300/80" />
                <span>
                  {draft.length}/{maxLength}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={onSubmit}
              disabled={!canSubmit || submitting}
              className="btn-gold mt-3 w-full flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-medium text-gold-100 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Send className="w-4 h-4" />
              <span>{submitting ? 'Sealing Submission...' : 'Submit'}</span>
            </button>
            <p className="mt-2 text-[11px] text-center text-stone-300/90">
              Minimum 10 characters · Hidden from Participant {isSideA ? 'B' : 'A'}
            </p>
          </>
        )
      ) : (
        <div className="flex-1 min-h-[144px] flex flex-col items-center justify-center rounded-xl border border-white/10 bg-black/35 p-4 text-center">
          <Lock className="w-6 h-6 text-stone-400/80 mb-2" />
          <p className="font-serif text-base text-stone-200">
            {!participant.joined
              ? 'Seat open for invitation'
              : participant.submitted
              ? 'Perspective submitted'
              : 'Drafting privately...'}
          </p>
          <p className="mt-1 text-xs text-stone-400 max-w-[240px]">
            {!participant.joined
              ? 'Share the room code above so they can join this courtroom.'
              : participant.submitted
              ? 'Sealed in the courtroom vault until deliberation concludes.'
              : 'You will not be able to read their submission.'}
          </p>
        </div>
      )}
    </section>
  );
}
