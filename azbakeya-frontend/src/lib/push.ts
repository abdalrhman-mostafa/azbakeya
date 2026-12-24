/**
 * The browser half of Web Push: permission, the service worker, the subscription, and the two calls
 * that keep the API's push_tokens table in step with this device.
 *
 * Nothing here runs on page load on its own. A browser only shows its permission prompt in answer to
 * a gesture, and asking on arrival is both blocked by Chrome and rude everywhere else, so the
 * subscription is only ever created from a button the reader pressed.
 */

export type PushPermission = "unsupported" | "default" | "granted" | "denied";

/** Whether this browser can do Web Push at all. A desktop Safari older than 16 cannot, and neither can a browser in a private window on some platforms. */
export function pushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function permission(): PushPermission {
  if (!pushSupported()) return "unsupported";
  return Notification.permission;
}

/**
 * The public VAPID key arrives base64url encoded and the browser wants raw bytes.
 *
 * The bytes are built on an ArrayBuffer that is allocated here rather than on whatever buffer a
 * view happened to come from, because `applicationServerKey` takes a `BufferSource` and TypeScript
 * will not accept a `Uint8Array` backed by a possibly-shared buffer.
 */
export function urlBase64ToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** The one registration this site has. Registering twice returns the same worker. */
export async function registerWorker(): Promise<ServiceWorkerRegistration> {
  return navigator.serviceWorker.register("/sw.js", { scope: "/" });
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration("/");
  if (!registration) return null;
  return registration.pushManager.getSubscription();
}

/** What the API stores in notifications.push_tokens.device_token for platform WEB. */
export function subscriptionJson(subscription: PushSubscription): string {
  return JSON.stringify(subscription.toJSON());
}

/**
 * Asks for permission, subscribes, and returns the subscription to post to the API.
 *
 * `userVisibleOnly` is not a preference: Chrome refuses a subscription without it, and a push that
 * shows nothing is exactly what the promise is meant to prevent.
 */
export async function subscribeToPush(vapidPublicKey: string): Promise<PushSubscription | null> {
  const answer = await Notification.requestPermission();
  if (answer !== "granted") return null;

  const registration = await registerWorker();
  await navigator.serviceWorker.ready;

  const existing = await registration.pushManager.getSubscription();
  if (existing) return existing;

  return registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
  });
}

/**
 * Drops the subscription and returns the token the API should forget. Null means there was nothing
 * subscribed, which is not a failure.
 */
export async function unsubscribeFromPush(): Promise<string | null> {
  const subscription = await currentSubscription();
  if (!subscription) return null;
  const token = subscriptionJson(subscription);
  await subscription.unsubscribe();
  return token;
}
