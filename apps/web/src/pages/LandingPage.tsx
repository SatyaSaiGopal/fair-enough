import { UserPlus, Users, FastForward } from 'lucide-react';
import { LaurelWreath, ScalesEmblem } from '../components/Emblems';

interface LandingPageProps {
  introActive: boolean;
  show2DCrest?: boolean;
  creating: boolean;
  error: string | null;
  onSkipIntro: () => void;
  onCreateRoom: () => void;
  onOpenJoin: () => void;
}

export function LandingPage({
  introActive,
  show2DCrest = false,
  creating,
  error,
  onSkipIntro,
  onCreateRoom,
  onOpenJoin,
}: LandingPageProps) {
  return (
    <main className="relative z-10 min-h-[100dvh] flex flex-col items-center justify-between px-5 py-8 sm:py-12">
      {/* Top minimal spacer / skip intro */}
      <div className="w-full max-w-4xl flex items-center justify-end min-h-[36px]">
        {introActive && (
          <button
            type="button"
            onClick={onSkipIntro}
            className="btn-glass inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium text-gold-100/90"
          >
            <span>Skip Intro</span>
            <FastForward className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Center Hero Title & CTA */}
      <div
        className={`flex flex-col items-center text-center transition-all duration-1000 ${
          introActive
            ? 'opacity-0 translate-y-6 pointer-events-none'
            : 'opacity-100 translate-y-0'
        }`}
      >
        {show2DCrest && (
          <ScalesEmblem className="w-16 h-12 sm:w-20 sm:h-16 mb-2 drop-shadow-[0_0_20px_rgba(230,197,101,0.45)]" />
        )}

        <div className="flex items-center justify-center gap-2.5 sm:gap-4">
          <LaurelWreath side="left" className="w-6 h-12 sm:w-9 sm:h-16" />
          <h1 className="gold-text font-serif text-4xl sm:text-6xl md:text-7xl font-semibold tracking-wide leading-none drop-shadow-[0_6px_28px_rgba(0,0,0,0.85)]">
            Fair Enough
          </h1>
          <LaurelWreath side="right" className="w-6 h-12 sm:w-9 sm:h-16" />
        </div>

        <p className="mt-3 font-italicSerif italic text-lg sm:text-2xl text-stone-100/90 tracking-wide drop-shadow">
          Two sides. One verdict.
        </p>

        {/* Ornamental divider */}
        <div className="mt-3 flex items-center gap-2.5 text-gold-400/70" aria-hidden="true">
          <span className="h-px w-14 sm:w-20 bg-gradient-to-r from-transparent to-gold-400/70" />
          <span className="h-1.5 w-1.5 rotate-45 bg-gold-300" />
          <span className="h-px w-14 sm:w-20 bg-gradient-to-l from-transparent to-gold-400/70" />
        </div>

        {/* Actions */}
        <div className="mt-8 sm:mt-10 flex flex-col sm:flex-row items-center gap-3.5 sm:gap-5 w-full max-w-md sm:max-w-lg justify-center">
          <button
            type="button"
            onClick={onCreateRoom}
            disabled={creating}
            className="btn-gold w-full sm:w-56 flex items-center justify-center gap-2.5 rounded-xl px-6 py-3.5 text-base font-medium text-gold-100 disabled:opacity-55"
          >
            <UserPlus className="w-5 h-5 text-gold-200" />
            <span>{creating ? 'Opening Room...' : 'Create Room'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenJoin}
            disabled={creating}
            className="btn-glass w-full sm:w-56 flex items-center justify-center gap-2.5 rounded-xl px-6 py-3.5 text-base font-medium text-stone-100 disabled:opacity-55"
          >
            <Users className="w-5 h-5 text-stone-200" />
            <span>Join Room</span>
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-5 max-w-md rounded-xl border border-red-400/40 bg-red-950/65 px-4 py-2.5 text-xs text-red-100 backdrop-blur-md"
          >
            {error}
          </div>
        )}
      </div>

      {/* Subtle footer disclaimer */}
      <footer
        className={`text-center text-xs text-stone-300/90 max-w-md drop-shadow transition-opacity duration-700 ${
          introActive ? 'opacity-0' : 'opacity-100'
        }`}
      >
        Fair Enough · Entertainment &amp; reflection only, not legal or moral advice.
      </footer>
    </main>
  );
}
