/** Hakito mark: a check whose short arm is a dot, the "little hook" of the name. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect width="64" height="64" rx="16" fill="currentColor" />
      <g
        fill="none"
        stroke="var(--background)"
        strokeWidth="7"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M27 44 47 21" />
        <path d="M17.5 34.5h.01" strokeWidth="8.5" />
      </g>
    </svg>
  );
}
