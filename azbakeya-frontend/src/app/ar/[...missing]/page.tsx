import { notFound } from "next/navigation";

// An address under /ar that matches no page. Without this, Next falls through to the root
// not-found and an Arabic reader gets the English page.
export default function ArabicMissing() {
  notFound();
}
