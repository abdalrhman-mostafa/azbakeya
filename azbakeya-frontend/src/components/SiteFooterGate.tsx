"use client";

import { usePathname } from "next/navigation";
import { ownsScreen } from "@/lib/chrome";
import type { ReactNode } from "react";

/**
 * The site footer, left off the pages that own the screen - decided where the address is known.
 *
 * The layout decides it for the first page load, which is what keeps the footer out of the first
 * paint on the conversation page. This decides it again on every navigation, because the root layout
 * is not rendered again when a reader moves inside the app: without this, arriving at the messages
 * page from anywhere else kept the footer of the page they came from.
 */
export function SiteFooterGate({ children }: { children: ReactNode }) {
  const pathname = usePathname() || "/";
  if (ownsScreen(pathname)) return null;
  return <>{children}</>;
}
