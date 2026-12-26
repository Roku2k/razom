/** Decoration only: the text next to each icon says the same, so they are hidden from readers. */
type IconProps = { size?: number };

const common = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
  focusable: false,
} as const;

export function TelegramIcon({ size = 22 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...common}>
      <path d="M21 3 3 10.5l6.5 2.5L12 20l2.8-5.2L21 3Z" />
      <path d="m9.5 13 5.3-3.7" />
    </svg>
  );
}

export function EnvelopeIcon({ size = 22 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...common}>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <path d="m4 7.5 8 6 8-6" />
    </svg>
  );
}

export function ChevronIcon({ size = 18 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" {...common}>
      <path d="m15 5-7 7 7 7" />
    </svg>
  );
}
