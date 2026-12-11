import type { SVGProps } from 'react';

/**
 * Hand-drawn stroke icons: 24 viewBox, 1.7px, round caps.
 * Size tokens (--icon-sm/md/lg = 16/20/24, tokens.css): 16 inline
 * meta + buttons, 20 navigation, 24 empty states. Pass `size` or
 * let component CSS size the svg; check/close glyphs inside circles
 * stay optically smaller by design. Fill is reserved for dots
 * (Dots/Grip and the day-arc sun dot).
 *
 * Day-arc family (logo-derived, one metaphor, four distinct states):
 * Today = sun on the descending arc; AddToToday = plus on the
 * horizon with a dot entering; Focus = large sun at the arc apex;
 * ReturnToLibrary = sun set below the horizon.
 */
export type IconProps = SVGProps<SVGSVGElement> & { size?: 16 | 20 | 24 };

function base({ size = 20, ...props }: IconProps) {
  return {
    viewBox: '0 0 24 24',
    width: size,
    height: size,
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    ...props,
  };
}

const ARC = 'M3.5 18.5 A8.5 8.5 0 0 1 20.5 18.5';

export function TodayIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d={ARC} />
      <circle cx="18.4" cy="9.8" r="2.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function AddToTodayIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d={ARC} />
      <path d="M12 10.8v5.6M9.2 13.6h5.6" />
      <circle className="tt-arc-dot" cx="5.4" cy="15.4" r="1.7" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function FocusIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d={ARC} />
      <circle className="tt-focus-dot" cx="12" cy="10" r="3.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function ReturnToLibraryIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M3.5 15.5 A8.5 8.5 0 0 1 20.5 15.5" />
      <path d="M3.5 15.5h17" />
      <circle cx="12" cy="19.6" r="2.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function InboxIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M3.5 13.5L6 5.8A2 2 0 0 1 7.9 4.5h8.2A2 2 0 0 1 18 5.8l2.5 7.7v3.7a2.3 2.3 0 0 1-2.3 2.3H5.8a2.3 2.3 0 0 1-2.3-2.3z" />
      <path d="M3.5 13.5H9l1.4 2h3.2l1.4-2h5.5" />
    </svg>
  );
}

export function ClockIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M12 7.4V12l3.1 2" />
    </svg>
  );
}

export function CalendarIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <rect x="3.6" y="5.2" width="16.8" height="15.2" rx="3" />
      <path d="M3.6 10h16.8M8 3.2v3.6M16 3.2v3.6" />
    </svg>
  );
}

export function SlidersIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M4 8h9M17.5 8H20M4 16h3.5M12 16h8" />
      <circle cx="15" cy="8" r="2.3" />
      <circle cx="9.5" cy="16" r="2.3" />
    </svg>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path className="tt-check-path" d="M4 12.5l5 5L20 6.5" />
    </svg>
  );
}

export function FolderIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M3.6 7.2A2.2 2.2 0 0 1 5.8 5h4l2 2.4h6.4a2.2 2.2 0 0 1 2.2 2.2v7.6a2.2 2.2 0 0 1-2.2 2.2H5.8a2.2 2.2 0 0 1-2.2-2.2z" />
    </svg>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="11" cy="11" r="6.6" />
      <path d="M16 16l4.6 4.6" />
    </svg>
  );
}

export function DotsIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden {...props}>
      <circle cx="5" cy="12" r="1.7" />
      <circle cx="12" cy="12" r="1.7" />
      <circle cx="19" cy="12" r="1.7" />
    </svg>
  );
}

export function XIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function ChevronLeftIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M14.5 5.5L8 12l6.5 6.5" />
    </svg>
  );
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M9.5 5.5L16 12l-6.5 6.5" />
    </svg>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M5.5 9.5L12 16l6.5-6.5" />
    </svg>
  );
}

export function ListIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M8.5 6.5H20M8.5 12H20M8.5 17.5H20" />
      <circle cx="4.6" cy="6.5" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="4.6" cy="12" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="4.6" cy="17.5" r="1.15" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function RepeatIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M17.5 4.8A8 8 0 0 1 19.6 12M6.5 19.2A8 8 0 0 1 4.4 12" />
      <path d="M18.6 2.6v3.4h-3.4M5.4 21.4v-3.4h3.4" />
    </svg>
  );
}

export function BellIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M6 16.5v-5a6 6 0 0 1 12 0v5l1.4 2.6H4.6z" />
      <path d="M10 21a2.2 2.2 0 0 0 4 0" />
    </svg>
  );
}

export function GripIcon({ size = 20, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden {...props}>
      <circle cx="9" cy="6" r="1.5" />
      <circle cx="15" cy="6" r="1.5" />
      <circle cx="9" cy="12" r="1.5" />
      <circle cx="15" cy="12" r="1.5" />
      <circle cx="9" cy="18" r="1.5" />
      <circle cx="15" cy="18" r="1.5" />
    </svg>
  );
}

export function ArchiveIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <rect x="3.6" y="4.6" width="16.8" height="4.4" rx="1.4" />
      <path d="M5.4 9v9.2A1.8 1.8 0 0 0 7.2 20h9.6a1.8 1.8 0 0 0 1.8-1.8V9M10 13.4h4" />
    </svg>
  );
}

export function TrashIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M4.5 6.5h15M9.5 6V4.8A1.3 1.3 0 0 1 10.8 3.5h2.4a1.3 1.3 0 0 1 1.3 1.3V6M6.5 6.5l.9 12.2A1.9 1.9 0 0 0 9.3 20.5h5.4a1.9 1.9 0 0 0 1.9-1.8l.9-12.2" />
    </svg>
  );
}

export function PencilIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M16.8 4.2a2.1 2.1 0 0 1 3 3L8.6 18.4 4 20l1.6-4.6z" />
    </svg>
  );
}

/** App logo mark; mirrors public/fav/task-tracer.svg (single source). */
export function LogoIcon({ size: _size, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 512 512" aria-hidden {...props}>
      <rect width="512" height="512" rx="114" fill="#171B28" />
      <path
        d="M88 332 A162 162 0 0 1 412 332"
        fill="none"
        stroke="#EDE6D6"
        strokeWidth="44"
        strokeLinecap="round"
      />
      <circle cx="370.4" cy="223.6" r="46" fill="#E8A33D" />
    </svg>
  );
}

export function DownloadIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M12 4v11M7.5 11.5 12 16l4.5-4.5M5 20h14" />
    </svg>
  );
}

export function InfoIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M12 11v5" />
      <circle cx="12" cy="7.8" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function AlertIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M12 4.2 21 19.4H3z" />
      <path d="M12 10v4.2" />
      <circle cx="12" cy="16.9" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}
