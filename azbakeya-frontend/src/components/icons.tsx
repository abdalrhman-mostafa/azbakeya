import type { ReactNode, SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 18, children, ...props }: P & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export function SearchIcon(p: P) {
  return (
    <Svg {...p}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.6-3.6" />
    </Svg>
  );
}

export function BookmarkIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="M7 4.5h10a1 1 0 0 1 1 1V20l-6-3.6L6 20V5.5a1 1 0 0 1 1-1Z" />
    </Svg>
  );
}

export function HeartIcon({ filled = false, ...p }: P & { filled?: boolean }) {
  return (
    <Svg {...p} fill={filled ? "currentColor" : "none"}>
      <path d="M12 20s-7-4.3-7-9.2A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.8C19 15.7 12 20 12 20Z" />
    </Svg>
  );
}

export function BellIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="M6.5 9.5a5.5 5.5 0 0 1 11 0c0 4 1.5 5.5 1.5 5.5H5s1.5-1.5 1.5-5.5Z" />
      <path d="M10 18.5a2 2 0 0 0 4 0" />
    </Svg>
  );
}

export function MessageIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="M4.5 6.5A2 2 0 0 1 6.5 4.5h11a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H10l-4.5 3.5v-3.5h-1Z" />
    </Svg>
  );
}

export function UserIcon(p: P) {
  return (
    <Svg {...p}>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 19.5c.8-3.1 3.6-5 7-5s6.2 1.9 7 5" />
    </Svg>
  );
}

export function ChevronDownIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="m7 10 5 5 5-5" />
    </Svg>
  );
}

export function ChevronLeftIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="m14 6-6 6 6 6" />
    </Svg>
  );
}

export function ChevronRightIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="m10 6 6 6-6 6" />
    </Svg>
  );
}

export function XIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="M6 6l12 12M18 6 6 18" />
    </Svg>
  );
}

export function MenuIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </Svg>
  );
}

/** Three dots: the way further into a menu, not a hamburger that opens one. */
export function MoreIcon(p: P) {
  return (
    <Svg {...p}>
      <circle cx="5.5" cy="12" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="18.5" cy="12" r="1.1" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function SlidersIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="M4 8h10M18 8h2M4 16h4M12 16h8" />
      <circle cx="16" cy="8" r="2" />
      <circle cx="10" cy="16" r="2" />
    </Svg>
  );
}

export function PlusIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

export function CheckIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="m5 12.5 4.5 4.5L19 7" />
    </Svg>
  );
}

export function MapPinIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="M12 21s6-5.2 6-10a6 6 0 1 0-12 0c0 4.8 6 10 6 10Z" />
      <circle cx="12" cy="11" r="2.2" />
    </Svg>
  );
}

export function EyeIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="M2.8 12S6 6.5 12 6.5 21.2 12 21.2 12 18 17.5 12 17.5 2.8 12 2.8 12Z" />
      <circle cx="12" cy="12" r="2.6" />
    </Svg>
  );
}

export function BookIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="M5 5.5A1.5 1.5 0 0 1 6.5 4H18v16H6.5A1.5 1.5 0 0 1 5 18.5Z" />
      <path d="M5 16.5h13" />
    </Svg>
  );
}

export function TrashIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="M4.5 7h15M9.5 7V5h5v2M6.5 7l.8 12h9.4l.8-12" />
    </Svg>
  );
}

export function PencilIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="M4.5 19.5h4L19 9a2.1 2.1 0 0 0-3-3L5.5 16.5Z" />
    </Svg>
  );
}

export function ShieldIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="M12 3.5 19 6v6c0 4.2-3 7-7 8.5C8 19 5 16.2 5 12V6Z" />
      <path d="m9 12 2.2 2.2L15 10" />
    </Svg>
  );
}

export function AlertIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="M12 4.5 21 19.5H3Z" />
      <path d="M12 10v4M12 17h.01" />
    </Svg>
  );
}

export function ArrowRightIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="M5 12h13M13 6.5 19.5 12 13 17.5" />
    </Svg>
  );
}

/** Up and down are the two orders a list can be in: lowest first, highest first. */
export function ArrowUpIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="M12 19V5M6.5 10.5 12 5l5.5 5.5" />
    </Svg>
  );
}

export function ArrowDownIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="M12 5v14M6.5 13.5 12 19l5.5-5.5" />
    </Svg>
  );
}

/**
 * The same arrow, pointing the way the reader reads: right in English, left in Arabic. Forward is a
 * direction, not a shape, so every surface that means "forward" takes this one and no button has to
 * decide for itself which way that is.
 */
export function ArrowForwardIcon({ className, ...p }: P) {
  return (
    <ArrowRightIcon
      {...p}
      className={className ? `rtl:-scale-x-100 ${className}` : "rtl:-scale-x-100"}
    />
  );
}

export function UploadIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="M12 16V5m0 0-4 4m4-4 4 4" />
      <path d="M4.5 16v2.5a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1V16" />
    </Svg>
  );
}

export function StoreIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="M4 9.5V19h16V9.5" />
      <path d="M3.5 9.5 5.5 5h13l2 4.5a2.6 2.6 0 0 1-5 .6 2.6 2.6 0 0 1-5 0 2.6 2.6 0 0 1-5-.6Z" />
    </Svg>
  );
}

export function LogOutIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="M14 5.5H6.5a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1H14" />
      <path d="M12.5 12H20m0 0-3-3m3 3-3 3" />
    </Svg>
  );
}

export function SwapIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="M4 8h13l-3-3M20 16H7l3 3" />
    </Svg>
  );
}

export function ClockIcon(p: P) {
  return (
    <Svg {...p}>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v4.3l2.6 1.6" />
    </Svg>
  );
}

export function SpinnerIcon({ size = 18, className, ...p }: P) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
      {...p}
    >
      <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.4" />
      <path
        d="M12 3.5a8.5 8.5 0 0 1 8.5 8.5"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function FlagIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="M6 20V4.5m0 0 5.5 1.6L18 4.5v8.2l-6.5 1.6L6 12.7" />
    </Svg>
  );
}

export function ScanIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16" />
      <path d="M4 12h16" />
    </Svg>
  );
}

export function BasketIcon(p: P) {
  return (
    <Svg {...p}>
      <path d="M3.5 9.5h17l-1.6 8.6a2 2 0 0 1-2 1.6H7.1a2 2 0 0 1-2-1.6L3.5 9.5Z" />
      <path d="M8.6 9.5 11.2 4m5.2 5.5L13.8 4" />
    </Svg>
  );
}
