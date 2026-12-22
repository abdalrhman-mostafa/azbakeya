/**
 * How Arabic counts a noun. One, two and three-to-ten each have their own shape, and from eleven
 * the noun goes back to the singular accusative: 15 يومًا, not 15 أيام. English has two shapes, so
 * the English side keeps its own singular and plural.
 */
export type CountForms = {
  /** One: نسخة واحدة */
  one: string;
  /** Two: نسختان */
  two: string;
  /** Three to ten, with {n} for the number: {n} نسخ */
  few: string;
  /** Eleven and above, with {n} for the number: {n} نسخة */
  many: string;
};

export function count(n: number, forms: CountForms): string {
  if (n === 1) return forms.one;
  if (n === 2) return forms.two;
  if (n >= 3 && n <= 10) return forms.few.replace("{n}", String(n));
  return forms.many.replace("{n}", String(n));
}
