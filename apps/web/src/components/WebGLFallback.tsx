export function WebGLFallback() {
  return (
    <div
      className="fixed inset-0 z-0 courtroom-fallback-bg overflow-hidden"
      aria-hidden="true"
    >
      {/* Subtle architectural walnut columns silhouette */}
      <div className="absolute inset-y-0 left-[6%] w-12 sm:w-20 bg-gradient-to-r from-[#0e0906] via-[#2b1a10] to-[#0b0705] opacity-70" />
      <div className="absolute inset-y-0 right-[6%] w-12 sm:w-20 bg-gradient-to-r from-[#0b0705] via-[#2b1a10] to-[#0e0906] opacity-70" />
      {/* Warm gold arch */}
      <div className="absolute left-1/2 top-[12%] -translate-x-1/2 w-[520px] max-w-[90vw] h-[340px] rounded-t-full border-t-2 border-x border-gold-400/20 bg-gradient-to-b from-gold-400/10 to-transparent" />
      {/* Dark marble table band */}
      <div className="absolute bottom-0 inset-x-0 h-28 bg-gradient-to-t from-obsidian via-[#171311]/95 to-transparent border-t border-gold-400/20" />
    </div>
  );
}
