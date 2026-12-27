"use client";

import { useEffect, useState } from "react";
import { apiGet } from "@/lib/api";

/**
 * Who is on the site right now.
 *
 * It asks the API every ten seconds and nothing else: no chart library, no websocket, no service.
 * When the tab is hidden it stops asking, because a page nobody is looking at should not be a page
 * that polls.
 */
type PageCount = { path: string; views: number; visitors: number };
type ReferrerCount = { host: string; views: number };
type DeviceCount = { device: string; views: number };

type Live = {
  onlineLast5Minutes: number;
  visitorsToday: number;
  viewsToday: number;
  viewsLastHour: number;
  topPages: PageCount[];
  referrers: ReferrerCount[];
  devices: DeviceCount[];
  countingSince: string | null;
};

const EVERY_MS = 10_000;

export function LiveTraffic() {
  const [data, setData] = useState<Live | null>(null);
  const [failed, setFailed] = useState(false);
  const [askedAt, setAskedAt] = useState<Date | null>(null);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const ask = async () => {
      try {
        const next = await apiGet<Live>("/api/admin/traffic/live");
        if (!alive) return;
        if (next) {
          setData(next);
          setFailed(false);
          setAskedAt(new Date());
        } else {
          setFailed(true);
        }
      } catch {
        if (alive) setFailed(true);
      }
      if (alive && !document.hidden) timer = setTimeout(ask, EVERY_MS);
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (timer) clearTimeout(timer);
        timer = null;
      } else if (!timer) {
        void ask();
      }
    };

    void ask();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  if (!data) {
    return (
      <p className="t-meta text-muted">
        {failed ? "The traffic numbers could not be read. They will be asked for again in ten seconds." : "Reading…"}
      </p>
    );
  }

  const number = (value: number) => value.toLocaleString("en-US");
  const empty = data.viewsToday === 0;

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Figure label="On the site now" value={number(data.onlineLast5Minutes)} hint="last 5 minutes" accent />
        <Figure label="Visitors today" value={number(data.visitorsToday)} hint="one per session" />
        <Figure label="Page views today" value={number(data.viewsToday)} hint={`${number(data.viewsLastHour)} in the last hour`} />
        <Figure
          label="Counting since"
          value={data.countingSince ? new Date(data.countingSince).toLocaleDateString("en-GB", { day: "2-digit", month: "short" }) : "—"}
          hint="Cairo time"
        />
      </div>

      {empty ? (
        <p className="t-prose text-muted">
          No page has been read today yet. The numbers fill as people arrive; nothing here is
          estimated or back-filled.
        </p>
      ) : null}

      <section>
        <h2 className="t-label text-muted">Pages today</h2>
        <table className="mt-3 w-full text-left text-sm">
          <thead className="t-meta text-muted">
            <tr>
              <th className="py-1 font-normal">Path</th>
              {/* On a phone the two number columns collide, so the visitors column waits for a
                  screen that can hold it. The count that matters on a phone is the views. */}
              <th className="py-1 pl-4 text-right font-normal">Views</th>
              <th className="hidden py-1 pl-4 text-right font-normal sm:table-cell">Visitors</th>
            </tr>
          </thead>
          <tbody>
            {data.topPages.map((page) => (
              <tr key={page.path} className="border-t border-rule-2">
                <td className="py-1.5 break-all" dir="ltr">{page.path}</td>
                <td className="py-1.5 pl-4 text-right tabular-nums">{number(page.views)}</td>
                <td className="hidden py-1.5 pl-4 text-right tabular-nums sm:table-cell">{number(page.visitors)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div className="grid gap-8 sm:grid-cols-2">
        <section>
          <h2 className="t-label text-muted">Where they came from</h2>
          <ul className="mt-3 space-y-1 text-sm">
            {data.referrers.map((row) => (
              <li key={row.host} className="flex justify-between border-t border-rule-2 py-1.5">
                <span dir="ltr" className="break-all">{row.host}</span>
                <span className="tabular-nums">{number(row.views)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h2 className="t-label text-muted">Device</h2>
          <ul className="mt-3 space-y-1 text-sm">
            {data.devices.map((row) => (
              <li key={row.device} className="flex justify-between border-t border-rule-2 py-1.5">
                <span className="capitalize">{row.device}</span>
                <span className="tabular-nums">{number(row.views)}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <p className="t-meta text-muted">
        {failed ? "The last read failed; showing the numbers from " : "Updated "}
        {askedAt ? askedAt.toLocaleTimeString("en-GB") : "—"} · refreshes every 10 seconds · no
        addresses, no accounts, nothing that identifies a reader.
      </p>
    </div>
  );
}

function Figure({ label, value, hint, accent }: { label: string; value: string; hint?: string; accent?: boolean }) {
  return (
    <div className="border-t border-rule-2 pt-3">
      <p className="t-meta text-muted">{label}</p>
      <p className={`font-display text-[28px] leading-none font-semibold tabular-nums ${accent ? "text-accent" : ""}`}>
        {value}
      </p>
      {hint ? <p className="t-meta mt-1 text-muted">{hint}</p> : null}
    </div>
  );
}
