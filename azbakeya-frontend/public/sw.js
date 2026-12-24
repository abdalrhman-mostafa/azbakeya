/*
 * Azbakeya's service worker: one job, and it is the one the browser cannot do without it.
 *
 * A push arrives here, not on the page. The page may not exist at the time: the phone is in a
 * pocket and the tab was closed an hour ago. So this file is served from the site root and it stays
 * as small as it can, because everything it does runs outside React and cannot import a single
 * component of the site.
 *
 * It never touches the notification's contents beyond showing them: the title, body and link are
 * chosen by the API (in the reader's own language) and arrive in the payload. If the payload is
 * empty or unreadable, the fallback below is what a person sees, which is why it says nothing
 * specific rather than guessing.
 */

const FALLBACK_URL = "/notifications";
const FALLBACK_TITLE = "أزبكية";
const FALLBACK_BODY = "فيه حاجة جديدة مستنياك.";
const ICON = "/icons/icon-192.png";

self.addEventListener("install", () => {
  // A new worker takes over at once: a notification that arrives between two page loads should not
  // wait for every tab to be closed first.
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

function readPayload(event) {
  const fallback = { title: FALLBACK_TITLE, body: FALLBACK_BODY, url: FALLBACK_URL, tag: undefined };
  if (!event.data) return fallback;

  let data = null;
  try {
    data = event.data.json();
  } catch {
    // Not JSON. Some senders post plain text; that is still better than the fallback.
    try {
      const text = event.data.text();
      return text ? { ...fallback, body: text } : fallback;
    } catch {
      return fallback;
    }
  }

  if (!data || typeof data !== "object") return fallback;

  const title = typeof data.title === "string" && data.title.trim() ? data.title.trim() : fallback.title;
  const body = typeof data.body === "string" && data.body.trim() ? data.body.trim() : fallback.body;
  const url = typeof data.url === "string" && data.url.startsWith("/") ? data.url : fallback.url;
  const tag = typeof data.tag === "string" && data.tag ? data.tag : undefined;
  return { title, body, url, tag };
}

self.addEventListener("push", (event) => {
  const payload = readPayload(event);

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: ICON,
      badge: ICON,
      // One tag means one notification on the device: a second message about the same thing
      // replaces the first instead of stacking. With no tag, each one stays.
      tag: payload.tag,
      renotify: Boolean(payload.tag),
      data: { url: payload.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(
    (event.notification.data && event.notification.data.url) || FALLBACK_URL,
    self.location.origin,
  ).href;

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });

      // A tab already showing exactly this page: bring it forward, do not open a second one.
      const same = windows.find((client) => client.url.split("#")[0] === target);
      if (same) {
        await same.focus();
        return;
      }

      // A tab on the site but on another page: send that one to the notification's page. This is
      // what a person expects from a click on a notification; a pile of tabs is not.
      const ours = windows.find((client) => {
        try {
          return new URL(client.url).origin === self.location.origin;
        } catch {
          return false;
        }
      });
      if (ours) {
        try {
          await ours.focus();
          await ours.navigate(target);
          return;
        } catch {
          // An uncontrolled client cannot be navigated; opening a window is the honest fallback.
        }
      }

      await self.clients.openWindow(target);
    })(),
  );
});
