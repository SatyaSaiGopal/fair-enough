import { useState, useEffect, type FormEvent } from 'react';
import { X, Users, ArrowRight } from 'lucide-react';
import { ROOM_CODE_LENGTH } from '@fair-enough/shared';

interface JoinRoomModalProps {
  open: boolean;
  initialCode?: string;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (code: string, displayName?: string) => void;
}

export function JoinRoomModal({
  open,
  initialCode = '',
  loading,
  error,
  onClose,
  onSubmit,
}: JoinRoomModalProps) {
  const [code, setCode] = useState(initialCode.toUpperCase());
  const [displayName, setDisplayName] = useState('');

  useEffect(() => {
    if (open) {
      setCode(initialCode.toUpperCase());
    }
  }, [open, initialCode]);

  if (!open) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (code.trim().length !== ROOM_CODE_LENGTH) return;
    onSubmit(code.trim().toUpperCase(), displayName.trim() || undefined);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="join-modal-title"
    >
      <div className="glass-surface relative w-full max-w-md rounded-2xl p-6 sm:p-7">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-full p-1.5 text-stone-400 hover:text-gold-200 hover:bg-white/5 transition-colors"
          aria-label="Close join room dialog"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3 mb-5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-gold-400/40 bg-gold-400/10 text-gold-300">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h2 id="join-modal-title" className="font-serif text-xl text-gold-100 tracking-wide">
              Join Courtroom
            </h2>
            <p className="text-xs text-stone-400">
              Enter the 6-character code shared by Participant A.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="join-room-code" className="block text-xs uppercase tracking-widest text-stone-300 mb-1.5">
              Room Code
            </label>
            <input
              id="join-room-code"
              type="text"
              inputMode="text"
              autoFocus
              maxLength={ROOM_CODE_LENGTH}
              value={code}
              onChange={(e) =>
                setCode(e.target.value.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, ''))
              }
              placeholder="WR7K4D"
              className="w-full rounded-xl bg-black/50 border border-gold-400/35 px-4 py-3 text-center font-serif text-2xl tracking-[0.35em] text-gold-100 placeholder:text-stone-600 focus:outline-none focus:border-gold-300 focus:ring-2 focus:ring-gold-400/20"
            />
          </div>

          <div>
            <label htmlFor="join-display-name" className="block text-xs uppercase tracking-widest text-stone-300 mb-1.5">
              Your Label <span className="text-stone-500 normal-case tracking-normal">(optional)</span>
            </label>
            <input
              id="join-display-name"
              type="text"
              maxLength={32}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Participant B"
              className="w-full rounded-xl bg-black/45 border border-stone-600/50 px-3.5 py-2.5 text-sm text-stone-100 placeholder:text-stone-500 focus:outline-none focus:border-gold-300/70"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-400/40 bg-red-950/50 px-3.5 py-2.5 text-xs text-red-200"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || code.trim().length !== ROOM_CODE_LENGTH}
            className="btn-gold w-full flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-medium text-gold-100 disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <span>{loading ? 'Entering Courtroom...' : 'Enter Room'}</span>
            {!loading && <ArrowRight className="w-4 h-4" />}
          </button>
        </form>
      </div>
    </div>
  );
}
