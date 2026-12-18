"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { XIcon } from "@/components/icons";
import { usePresence } from "@/lib/motion";
import { cx } from "@/lib/ui";

/**
 * The dialog: the contact-seller sheet, the exchange proposal, the ISBN scanner.
 *
 * It stays mounted for the length of its exit so the close is a transition rather than a cut, and
 * it holds its start scale for one painted frame when it opens so the open has somewhere to come
 * from. Both states are 0.98 to 1 and back to 0.99 in globals.css; reduced motion skips them.
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const { mounted, state } = usePresence(open, 140);

  // The parent re-creates onClose on every render; reading it through a ref keeps the focus timer
  // and the scroll lock from restarting under the reader's hands.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!mounted) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onCloseRef.current();
    }
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    const timer = window.setTimeout(() => closeRef.current?.focus(), 30);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      window.clearTimeout(timer);
    };
  }, [mounted]);

  if (!mounted) return null;

  const widths = {
    sm: "max-w-sm",
    md: "max-w-lg",
    lg: "max-w-2xl",
  } as const;

  return (
    <div
      className="fixed inset-0 z-100 flex items-end justify-center p-0 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
      data-state={state}
    >
      <button
        type="button"
        aria-label="Close dialog"
        onClick={onClose}
        data-state={state}
        className="dialog-scrim absolute inset-0 bg-charcoal/30"
      />
      <div
        data-state={state}
        className={cx(
          "dialog-panel relative z-10 max-h-[90dvh] w-full overflow-y-auto overscroll-contain rounded-none bg-white p-6 border border-rule-2 sm:rounded-none",
          widths[size],
        )}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="modal-title"
              className="text-[19px] font-bold tracking-[-0.01em] text-charcoal"
            >
              {title}
            </h2>
            {description && (
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-taupe">
                {description}
              </p>
            )}
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex size-11 shrink-0 items-center justify-center rounded-none bg-oatmeal text-charcoal transition-colors duration-[140ms] ease-out hover:bg-sand"
          >
            <XIcon size={17} />
          </button>
        </div>

        {children && <div className="mt-5">{children}</div>}
        {footer && <div className="mt-6">{footer}</div>}
      </div>
    </div>
  );
}
