/**
 * The unread counter that sits on a header icon.
 *
 * It is a small circle with a ring in the page's cream, not a square: at 16px with square corners
 * the number read as a red block stuck on the icon, and it was as large as the icon it belonged to.
 * The ring is what separates the counter from the glyph underneath without moving the glyph.
 *
 * Visibility is the caller's business: the messages icon renders it whenever there is a count, the
 * bell only once a count has arrived while the reader is on the page, so a cold page load does not
 * play the pop.
 */
export function UnreadBadge({ count }: { count: number }) {
  return (
    <span className="badge" data-open="true" aria-hidden="true">
      <span className="badge-dot h-[13px] min-w-[13px] rounded-full bg-coral px-[2px] text-[8.5px] font-bold leading-none text-white tabular-nums ring-2 ring-cream">
        {count > 99 ? "99+" : count}
      </span>
    </span>
  );
}
