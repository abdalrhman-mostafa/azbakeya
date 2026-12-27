"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

import {
  GA_MEASUREMENT_ID,
  countsPageView,
  enableTracking,
  pageViewFields,
  tagReady,
  track,
} from "@/lib/analytics";

/**
 * The two things the site counts with, in one place: GoatCounter and Google Analytics 4.
 *
 * GoatCounter: one page view, no cookie and no identifier beyond what the service counts by itself.
 * It is added from the browser and stays loaded for the visit; the service reads the address off
 * each document it is in.
 *
 * GA4: the same gate (see `lib/analytics.ts`), but a page view is sent by hand on every navigation,
 * because the reader moves between pages without a document load. The tag's own first-load call is
 * switched off (`send_page_view: false`) and replaced by that event, so a visit is counted once per
 * page in both languages rather than once per document.
 */
const ENDPOINT = "https://azbakeya.goatcounter.com/count";
const SCRIPT = "https://gc.zgo.at/count.js";
const GA_SCRIPT = `https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`;

export function Analytics() {
  const pathname = usePathname();

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!countsPageView({ hostname: window.location.hostname, webdriver: !!navigator.webdriver, pathname })) return;

    // From here on the page may report events; before this nothing is collected at all.
    enableTracking();

    if (!window.gtag) {
      // The tag's own queue, in the shape gtag.js reads: the standard snippet pushes the `arguments`
      // object, not an array, and an entry it does not recognise is dropped without a word. Pushed
      // as an array, the config never took: gtag.js loaded, created no client id, set no cookie and
      // sent no page view at all.
      const queue: unknown[] = (window.dataLayer = window.dataLayer ?? []);
      window.gtag = function gtag() {
        // eslint-disable-next-line prefer-rest-params -- gtag.js reads the snippet's `arguments` object, not an array
        queue.push(arguments);
      };
      window.gtag("js", new Date());
      window.gtag("config", GA_MEASUREMENT_ID, { send_page_view: false });

      const script = document.createElement("script");
      script.async = true;
      script.src = GA_SCRIPT;
      // What was counted while the tag was still downloading is sent once it can be.
      script.onload = () => tagReady();
      document.head.appendChild(script);
    }

    track(
      "page_view",
      pageViewFields({
        pathname,
        search: window.location.search,
        href: window.location.href,
        title: document.title,
      }),
    );
  }, [pathname]);

  return null;
}
