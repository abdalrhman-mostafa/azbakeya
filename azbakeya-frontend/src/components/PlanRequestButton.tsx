"use client";

import { useState } from "react";
import { PlanRequestDialog } from "@/components/PlanRequestDialog";
import { cx, pill, pillBase, pillSize } from "@/lib/ui";

/**
 * The card's call to action: it opens the request dialog instead of sending the shop to the
 * register form. The dialog holds the words; this holds the state that says it is open.
 */
export function PlanRequestButton({
  planCode,
  planName,
  label,
  tone,
}: {
  planCode: string;
  planName: string;
  label: string;
  tone: "free" | "paid";
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cx(
          pillBase,
          pillSize.md,
          "mt-6 justify-center",
          tone === "free" ? pill.oatmeal : pill.coral,
        )}
      >
        {label}
      </button>
      {open && (
        <PlanRequestDialog planCode={planCode} planName={planName} onClose={() => setOpen(false)} />
      )}
    </>
  );
}
