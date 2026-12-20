import { cx } from "@/lib/ui";

/**
 * The heritage mark. Aref Ruqaa, the calligraphic Ruqaa face, set right to
 * left. The accessible name stays "Azbakeya".
 */
export function Wordmark({
  className,
  size = "nav",
}: {
  className?: string;
  size?: "nav" | "plate" | "band";
}) {
  return (
    <span
      role="img"
      aria-label="Azbakeya"
      className={cx("inline-block", className)}
    >
      <span
        dir="rtl"
        lang="ar"
        translate="no"
        className={cx(
          "font-ruqaa text-brown",
          size === "nav"
            ? "block text-[30px] leading-[1.35]"
            : size === "band"
              ? "block text-[26px] leading-[1.2]"
              : "block text-[64px] leading-[1.3] sm:text-[78px]",
        )}
      >
        أزبكية
      </span>
    </span>
  );
}
