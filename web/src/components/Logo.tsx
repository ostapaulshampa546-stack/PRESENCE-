export function Logo({ dark = false, compact = false }: { dark?: boolean; compact?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <svg viewBox="0 0 64 64" className="h-9 w-9 shrink-0" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill={dark ? '#ffffff' : '#0b1b3f'} />
        <path d="M18 34l9 9 19-20" fill="none" stroke="#2f7bff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {!compact && (
        <div className="leading-tight">
          <div className={`text-base font-extrabold tracking-wide ${dark ? 'text-white' : 'text-navy-900'}`}>SMART PRESENCE</div>
          <div className={`text-[11px] ${dark ? 'text-electric-400' : 'text-slate-500'}`}>Présence fiable, organisation maîtrisée</div>
        </div>
      )}
    </div>
  )
}
