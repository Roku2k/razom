/** Decoration only: the text next to each icon says the same, so they are hidden from readers. */
const common = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
  focusable: false,
} as const;

export function CameraIcon() {
  return (
    <svg width={22} height={22} {...common}>
      <path d="M4 8h3l1.6-2.5h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" />
      <circle cx="12" cy="13" r="3.5" />
    </svg>
  );
}

export function HomeIcon() {
  return (
    <svg width={22} height={22} {...common} strokeWidth={2}>
      <path d="M3 11 12 4l9 7v9H3z" />
    </svg>
  );
}

export function GroupIcon() {
  return (
    <svg width={22} height={22} {...common} strokeWidth={2}>
      <circle cx="9" cy="8" r="3" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M3 19c0-3 3-5 6-5s6 2 6 5M15 15c3 0 6 1.5 6 4" />
    </svg>
  );
}

export function PersonIcon() {
  return (
    <svg width={22} height={22} {...common} strokeWidth={2}>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 4-6 8-6s8 2 8 6" />
    </svg>
  );
}

export function CheckIcon() {
  return (
    <svg width={18} height={18} {...common} strokeWidth={2.4}>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

export function SwapIcon() {
  return (
    <svg width={15} height={15} {...common} strokeWidth={2}>
      <path d="M20 11a8 8 0 0 0-14.3-4L3 9.5M3 4.5v5h5M4 13a8 8 0 0 0 14.3 4l2.7-2.5M21 19.5v-5h-5" />
    </svg>
  );
}
