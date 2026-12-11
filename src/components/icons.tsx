import type { SVGProps } from 'react';

/** Stroke icons from the v3 mockup: 1.7px, round caps. */
function base(props: SVGProps<SVGSVGElement>) {
  return {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    ...props,
  };
}

export function SunIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.2 5.2l1.7 1.7M17.1 17.1l1.7 1.7M18.8 5.2l-1.7 1.7M6.9 17.1l-1.7 1.7" />
    </svg>
  );
}

export function InboxIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M3.5 13.5L6 5.8A2 2 0 0 1 7.9 4.5h8.2A2 2 0 0 1 18 5.8l2.5 7.7v3.7a2.3 2.3 0 0 1-2.3 2.3H5.8a2.3 2.3 0 0 1-2.3-2.3z" />
      <path d="M3.5 13.5H9l1.4 2h3.2l1.4-2h5.5" />
    </svg>
  );
}

export function ClockIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="12" r="8.6" />
      <path d="M12 7.4V12l3.1 2" />
    </svg>
  );
}

export function CalendarIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <rect x="3.6" y="5.2" width="16.8" height="15.2" rx="3" />
      <path d="M3.6 10h16.8M8 3.2v3.6M16 3.2v3.6" />
    </svg>
  );
}

export function FlagIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M5.5 21.5v-17" />
      <path d="M5.5 5c3.2-1.8 6.3 1.6 9.5 0 1.4-.7 2.7-.6 3.5-.2v8.4c-.8-.4-2.1-.5-3.5.2-3.2 1.6-6.3-1.8-9.5 0" />
    </svg>
  );
}

export function FlagFilledIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden {...props}>
      <path d="M5 21V4.5C8.2 2.7 11.4 6 14.6 4.4c1.4-.7 2.8-.6 3.9-.2v8.6c-1.1-.4-2.5-.5-3.9.2C11.4 14.6 8.2 11.3 5 13.1z" />
    </svg>
  );
}

export function SlidersIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M4 8h9M17.5 8H20M4 16h3.5M12 16h8" />
      <circle cx="15" cy="8" r="2.3" />
      <circle cx="9.5" cy="16" r="2.3" />
    </svg>
  );
}

export function PlusIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function CheckIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M4 12.5l5 5L20 6.5" />
    </svg>
  );
}

export function FolderIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M3.6 7.2A2.2 2.2 0 0 1 5.8 5h4l2 2.4h6.4a2.2 2.2 0 0 1 2.2 2.2v7.6a2.2 2.2 0 0 1-2.2 2.2H5.8a2.2 2.2 0 0 1-2.2-2.2z" />
    </svg>
  );
}

export function SearchIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <circle cx="11" cy="11" r="6.6" />
      <path d="M16 16l4.6 4.6" />
    </svg>
  );
}

export function DotsIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden {...props}>
      <circle cx="5" cy="12" r="1.7" />
      <circle cx="12" cy="12" r="1.7" />
      <circle cx="19" cy="12" r="1.7" />
    </svg>
  );
}

export function XIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function ChevronLeftIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M14.5 5.5L8 12l6.5 6.5" />
    </svg>
  );
}

export function ChevronRightIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M9.5 5.5L16 12l-6.5 6.5" />
    </svg>
  );
}

export function ChevronDownIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M5.5 9.5L12 16l6.5-6.5" />
    </svg>
  );
}

export function ListIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M8.5 6.5H20M8.5 12H20M8.5 17.5H20" />
      <circle cx="4.6" cy="6.5" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="4.6" cy="12" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="4.6" cy="17.5" r="1.15" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function RepeatIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M17.5 4.8A8 8 0 0 1 19.6 12M6.5 19.2A8 8 0 0 1 4.4 12" />
      <path d="M18.6 2.6v3.4h-3.4M5.4 21.4v-3.4h3.4" />
    </svg>
  );
}

export function BellIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M6 16.5v-5a6 6 0 0 1 12 0v5l1.4 2.6H4.6z" />
      <path d="M10 21a2.2 2.2 0 0 0 4 0" />
    </svg>
  );
}

export function GripIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden {...props}>
      <circle cx="9" cy="6" r="1.5" />
      <circle cx="15" cy="6" r="1.5" />
      <circle cx="9" cy="12" r="1.5" />
      <circle cx="15" cy="12" r="1.5" />
      <circle cx="9" cy="18" r="1.5" />
      <circle cx="15" cy="18" r="1.5" />
    </svg>
  );
}

export function TargetIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="12" r="8.4" />
      <circle cx="12" cy="12" r="4.6" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function ArchiveIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <rect x="3.6" y="4.6" width="16.8" height="4.4" rx="1.4" />
      <path d="M5.4 9v9.2A1.8 1.8 0 0 0 7.2 20h9.6a1.8 1.8 0 0 0 1.8-1.8V9M10 13.4h4" />
    </svg>
  );
}

export function TrashIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M4.5 6.5h15M9.5 6V4.8A1.3 1.3 0 0 1 10.8 3.5h2.4a1.3 1.3 0 0 1 1.3 1.3V6M6.5 6.5l.9 12.2A1.9 1.9 0 0 0 9.3 20.5h5.4a1.9 1.9 0 0 0 1.9-1.8l.9-12.2" />
    </svg>
  );
}

export function PencilIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M16.8 4.2a2.1 2.1 0 0 1 3 3L8.6 18.4 4 20l1.6-4.6z" />
    </svg>
  );
}

/** App logo mark; mirrors public/fav/task-tracer.svg (single source). */
export function LogoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 512 512" aria-hidden {...props}>
      <defs>
        <linearGradient id="logo-tile" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1e4d3f" />
          <stop offset="1" stopColor="#153a2f" />
        </linearGradient>
        <clipPath id="logo-round">
          <rect width="512" height="512" rx="112" />
        </clipPath>
      </defs>
      <g clipPath="url(#logo-round)">
        <rect width="512" height="512" fill="url(#logo-tile)" />
        <g fill="none" stroke="#6fcea6" strokeWidth="18">
          <circle cx="128" cy="396" r="92" opacity="0.45" />
          <circle cx="128" cy="396" r="168" opacity="0.27" />
          <circle cx="128" cy="396" r="244" opacity="0.15" />
        </g>
        <path
          d="M182 282 L258 360 L398 192"
          fill="none"
          stroke="#f8f5ee"
          strokeWidth="50"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="128" cy="396" r="25" fill="#6fcea6" />
      </g>
    </svg>
  );
}
