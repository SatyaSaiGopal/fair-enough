import { RotateCcw, ShieldAlert } from 'lucide-react';
import type { VerdictRecord } from '@fair-enough/shared';
import { LaurelWreath, ScalesEmblem } from './Emblems';

interface VerdictRevealProps {
  verdict: VerdictRecord;
  visible: boolean;
  onNewRoom: () => void;
}

export function VerdictReveal({ verdict, visible, onNewRoom }: VerdictRevealProps) {
  const accentBorder =
    verdict.label === 'PERSON_A'
      ? 'border-[#6e97c4]/60 shadow-[0_0_48px_rgba(110,151,196,0.28)]'
      : verdict.label === 'PERSON_B'
      ? 'border-[#c26a6f]/60 shadow-[0_0_48px_rgba(194,106,111,0.28)]'
      : 'border-gold-400/55 shadow-[0_0_48px_rgba(212,175,55,0.26)]';

  const titleColor =
    verdict.label === 'PERSON_A'
      ? 'text-[#cde2f7]'
      : verdict.label === 'PERSON_B'
      ? 'text-[#f5c7ca]'
      : 'gold-text';

  return (
    <div
      className={`mx-auto w-full max-w-xl transition-all duration-700 ${
        visible ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 translate-y-4 scale-95 pointer-events-none'
      }`}
      role="status"
      aria-live="polite"
    >
      {/* Gold Verdict pill */}
      <div className="flex justify-center mb-[-14px] relative z-10">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-gold-300/75 bg-[#231910] px-5 py-1 font-serif text-xs uppercase tracking-[0.22em] text-gold-200 shadow-lg">
          {verdict.safetyFlagged ? (
            <>
              <ShieldAlert className="w-3.5 h-3.5" />
              Care Notice
            </>
          ) : (
            'Verdict'
          )}
        </span>
      </div>

      <div className={`glass-surface rounded-2xl border ${accentBorder} px-5 pt-8 pb-6 sm:px-8 text-center`}>
        <div className="flex items-center justify-center gap-3 sm:gap-5">
          <LaurelWreath side="left" className="w-6 h-12 sm:w-7 sm:h-14 shrink-0" />
          <h2 className={`font-serif text-2xl sm:text-4xl font-semibold tracking-wide ${titleColor}`}>
            {verdict.title}
          </h2>
          <LaurelWreath side="right" className="w-6 h-12 sm:w-7 sm:h-14 shrink-0" />
        </div>

        <div className="my-3 flex justify-center">
          <ScalesEmblem className="w-9 h-7 opacity-90" />
        </div>

        <p className="font-italicSerif text-lg sm:text-xl leading-snug text-stone-100 max-w-md mx-auto">
          {verdict.explanation}
        </p>

        <div className="mt-5 flex flex-col items-center gap-1 text-[11px] text-stone-400">
          <span>{verdict.notice}</span>
          <span className="text-stone-500">
            Evaluated via{' '}
            {verdict.provider === 'custom-ml'
              ? `Fair Enough ML (${verdict.modelVersion}${
                  verdict.confidence !== null ? `, ${Math.round(verdict.confidence * 100)}% conf.` : ''
                })`
              : verdict.provider === 'gemini'
              ? `Google Gemini (${verdict.modelVersion})`
              : 'Safety Gate'}
          </span>
        </div>

        <div className="mt-6 flex justify-center">
          <button
            type="button"
            onClick={onNewRoom}
            className="btn-gold inline-flex items-center justify-center gap-2 rounded-xl px-7 py-3 text-sm font-medium text-gold-100"
          >
            <RotateCcw className="w-4 h-4" />
            <span>New Room</span>
          </button>
        </div>
      </div>
    </div>
  );
}
