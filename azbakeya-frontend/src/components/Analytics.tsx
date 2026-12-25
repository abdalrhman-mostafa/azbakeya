"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * GoatCounter: one page view, no cookie and no identifier beyond what the service counts by itself.
 *
 * The gate is the whole point of this file. The script is added from the browser, and only when all
 * three hold: the page is on the real domain, it is not an admin page, and the browser is not driven
 * by automation. That last one is what keeps our own noise out of his numbers: the verification
 * journeys run in a real Chrome against the live site, and every automation sets `navigator.webdriver`,
 * so their visits never reach GoatCounter, while a reader's do.
 */
const SITE = "azbakeya.com";
const ENDPOINT = "https://azbakeya.goatcounter.com/count";
const SCRIPT = "https://gc.zgo.at/count.js";

export function Analytics() {
  const pathname = usePathname();

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.location.hostname !== SITE) return; // localhost, a preview, CI
    if (navigator.webdriver) return; // the verification journeys and any other automation
    if (pathname.startsWith("/admin")) return; // the admin surface stays uncounted
    if (document.querySelector(`script[src="${SCRIPT}"]`)) return;

    const script = document.createElement("script");
    script.async = true;
    script.src = SCRIPT;
    script.dataset.goatcounter = ENDPOINT;
    document.head.appendChild(script);
  }, [pathname]);

  return null;
}
