/** Shared surface, type and button rules for the archive look. */
export const pillBase =
  "inline-flex items-center justify-center gap-2 text-[10px] font-medium tracking-[0.2em] uppercase whitespace-nowrap transition-[background-color,color,border-color,transform] duration-[140ms] ease-out active:translate-y-px disabled:pointer-events-none disabled:opacity-40";

export const pillSize = {
  sm: "h-11 px-4 text-[9.5px]",
  md: "h-11 px-5",
  lg: "h-12 px-6",
} as const;

export const pill = {
  lavender: "bg-brown text-cream-2 border border-brown hover:bg-brown-2",
  coral: "bg-brown text-cream-2 border border-brown hover:bg-brown-2",
  oatmeal: "bg-transparent text-brown-2 border border-rule-2 hover:border-brown hover:text-brown",
  slate: "bg-transparent text-brown border border-brown hover:bg-brown hover:text-cream-2",
  sage: "bg-brown text-cream-2 border border-brown hover:bg-brown-2",
  white: "bg-cream-2 text-brown border border-rule-2 hover:border-brown",
  gradient: "bg-brown text-cream-2 border border-brown hover:bg-brown-2",
  /** The one primary action on a screen: the accent, spent deliberately. */
  accent: "bg-accent text-cream-2 border border-accent hover:bg-oxblood-ink hover:border-oxblood-ink",
  ghost: "text-brown-2 border border-transparent hover:text-brown hover:border-rule",
  outline: "bg-transparent text-brown-2 border border-rule hover:border-brown",
  cream: "bg-cream text-brown border border-cream hover:bg-cream-2",
} as const;

export const card = "border border-rule bg-cream-2";
export const panel = "border border-rule-2 bg-cream-2";

export const field =
  "w-full border border-rule-2 bg-cream-2 px-3.5 py-2.5 text-[16px] sm:text-[14px] text-brown transition-colors duration-[140ms] ease-out placeholder:text-muted focus:border-brown focus:outline-none focus-visible:outline-none";

export const label = "mb-2 block text-[9.5px] font-medium tracking-[0.2em] uppercase text-muted";

export const chip =
  "inline-flex h-11 items-center gap-1.5 border px-3.5 text-[10px] font-medium tracking-[0.14em] uppercase transition-colors duration-[140ms] ease-out";

export const sectionTitle =
  "font-display text-[1.375rem] leading-tight font-semibold tracking-[-0.012em] text-brown";

export const pageTitle =
  "font-display text-[34px] leading-[1.05] font-semibold tracking-[-0.02em] text-brown sm:text-[42px]";

export const muted = "text-[13px] text-muted";

export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}
