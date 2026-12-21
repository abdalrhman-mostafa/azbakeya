import type {
  Condition,
  ExchangeStatus,
  ListingStatus,
  ListingType,
} from "@/data/types";
import { cx } from "@/lib/ui";

const BASE =
  "inline-flex items-center text-[8.5px] font-medium tracking-[0.18em] uppercase whitespace-nowrap";

// Status is carried by the word and the ink weight, not by hue: brass is the page accent and
// it is not spent on a badge.
const CONDITION_STYLE: Record<Condition, string> = {
  New: "text-brown",
  "Like New": "text-brown",
  Good: "text-brown-2",
  Acceptable: "text-muted",
};

export function ConditionBadge({
  condition,
  className,
}: {
  condition: Condition;
  className?: string;
}) {
  return <span className={cx(BASE, CONDITION_STYLE[condition], className)}>{condition}</span>;
}

const LISTING_STYLE: Record<ListingType, string> = {
  "For Sale": "text-brown-2",
  Exchange: "text-brown-2",
  "Sale or Exchange": "text-muted",
};

export function ListingTypeBadge({ type }: { type: ListingType }) {
  return <span className={cx(BASE, LISTING_STYLE[type])}>{type}</span>;
}

const STATUS_STYLE: Record<ListingStatus, string> = {
  Draft: "text-muted",
  Active: "text-brown",
  Reserved: "text-brown-2",
  Sold: "text-brown-2",
  Expired: "text-muted",
  Hidden: "text-muted",
  Deleted: "text-muted",
};

export function StatusBadge({
  status,
  label,
}: {
  status: ListingStatus;
  /** The word a page shows for this status, when "Expired" is not what the person did. */
  label?: string;
}) {
  return (
    <span className={cx(BASE, "border border-rule px-2 py-1", STATUS_STYLE[status])}>
      {label ?? status}
    </span>
  );
}

const EXCHANGE_STYLE: Record<ExchangeStatus, string> = {
  Pending: "text-brown-2",
  Accepted: "text-brown",
  Rejected: "text-brown-2",
  Cancelled: "text-muted",
  Completed: "text-brown-2",
};

export function ExchangeBadge({ status }: { status: ExchangeStatus }) {
  return (
    <span className={cx(BASE, "border border-rule px-2 py-1", EXCHANGE_STYLE[status])}>
      {status}
    </span>
  );
}

/**
 * The verified badge, which only a bookstore can earn: the API sets `verified` when the store
 * profile has a `verified_at`, and never for an individual, whose account is email-verified and
 * which this badge does not speak about. The type is required rather than optional so a caller
 * cannot render "Verified Bookstore" beside a person.
 */
export function VerifiedPill({
  verified,
  type,
  tone = "slate",
}: {
  verified: boolean;
  type: "Individual" | "Bookstore";
  tone?: "slate" | "lavender" | "sage";
}) {
  if (!verified || type !== "Bookstore") return null;
  const tones = {
    slate: "text-brown-2",
    lavender: "text-brown-2",
    sage: "text-brown-2",
  } as const;
  return (
    <span className={cx(BASE, "border border-rule px-2 py-1", tones[tone])}>
      Verified Bookstore
    </span>
  );
}

export function SellerTypePill({ type }: { type: "Individual" | "Bookstore" }) {
  return (
    <span className={cx(BASE, "border border-rule px-2 py-1 text-muted")}>{type}</span>
  );
}
