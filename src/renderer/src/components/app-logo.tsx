/**
 * The app's mark: a gauntlet that holds one stone for each agent, and a
 * larger one for the human who decides. The stones take the agents' colours.
 */
export function AppLogo({ className }: { className?: string }): React.JSX.Element {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <g fill="var(--logo-metal)">
        <rect x="17" y="11" width="7" height="24" rx="3.5" />
        <rect x="25" y="6" width="7" height="29" rx="3.5" />
        <rect x="33" y="8" width="7" height="27" rx="3.5" />
        <rect x="41" y="14" width="6.5" height="21" rx="3.25" />
        <rect x="12" y="24" width="8" height="20" rx="4" transform="rotate(-32 16 44)" />
        <rect x="17" y="26" width="30.5" height="21" rx="5" />
        <path d="M19 45.5h26.5l4 12.5a1.5 1.5 0 0 1-1.4 2H16.4a1.5 1.5 0 0 1-1.4-2z" />
      </g>
      <g fill="none" stroke="var(--logo-line)" strokeWidth="1.4" strokeLinecap="round">
        <path d="M18.6 20h3.8M26.6 17h3.8M34.6 18.5h3.8M42.5 22.5h3.5" />
        <path d="M18.8 47.6h26.9M17 54h30.5" />
      </g>
      <g stroke="var(--logo-line)" strokeWidth="1">
        <circle cx="20.5" cy="29.5" r="2.6" fill="var(--agent-1)" />
        <circle cx="28.5" cy="29" r="2.6" fill="var(--agent-2)" />
        <circle cx="36.5" cy="29" r="2.6" fill="var(--agent-3)" />
        <circle cx="44.2" cy="29.8" r="2.6" fill="var(--agent-4)" />
        <path
          d="M32.2 33.6 36.6 39 32.2 44.4 27.8 39Z"
          fill="var(--logo-stone)"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  )
}
