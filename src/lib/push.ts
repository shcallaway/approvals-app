/** Web Push uses one subscription per browser profile and app origin. */
import type { PushDevices, PushResult } from "../gen/api.gen";
import {
  PushDevicesSchema,
  PushResultSchema,
  PushVapidKeySchema,
} from "../gen/schemas.gen";
import { api } from "./api";

const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

export const isIOS = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function deviceLabel(): string {
  const ua = navigator.userAgent;
  if (isIOS()) return ua.includes("iPhone") ? "iPhone" : "iPad";
  const browser = browserName(ua);
  if (ua.includes("Android")) return `${browser} on Android`;
  if (ua.includes("Macintosh")) return `${browser} on Mac`;
  if (ua.includes("Windows")) return `${browser} on Windows`;
  if (ua.includes("Linux")) return `${browser} on Linux`;
  return browser;
}

/** Order matters: Edge and Chrome user agents also contain "Safari/". */
function browserName(ua: string): string {
  if (ua.includes("Edg/")) return "Edge";
  if (ua.includes("Firefox/")) return "Firefox";
  if (ua.includes("Chrome/")) return "Chrome";
  if (ua.includes("Safari/")) return "Safari";
  return "Browser";
}

const supported = () =>
  window.isSecureContext &&
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;

export function registerServiceWorker(): void {
  if (!("serviceWorker" in navigator)) return;
  void navigator.serviceWorker.register("/sw.js").catch((err: unknown) => {
    console.warn("service worker registration failed", err);
  });
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const raw = atob(base64url.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function fingerprint(endpoint: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(endpoint),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

type BrowserPush =
  | { state: "unsupported" | "needs-install" | "blocked" | "unavailable" }
  | { state: "on"; sub: PushSubscription; fingerprint: string }
  | {
      state: "off";
      manager: PushManager;
      key: Uint8Array<ArrayBuffer>;
      sub: PushSubscription | null;
    };

async function readBrowserPush(
  devices: PushDevices["devices"],
): Promise<BrowserPush> {
  if (isIOS() && !isStandalone()) return { state: "needs-install" };
  if (!supported()) return { state: "unsupported" };
  if (Notification.permission === "denied") return { state: "blocked" };

  const [vapid] = await Promise.all([
    api("/push/vapid-key", PushVapidKeySchema),
    navigator.serviceWorker.register("/sw.js"),
  ]);
  const { pushManager: manager } = await navigator.serviceWorker.ready;
  const sub = await manager.getSubscription();
  if (sub) {
    const id = await fingerprint(sub.endpoint);
    if (devices.some((device) => device.fingerprint === id))
      return { state: "on", sub, fingerprint: id };
  }
  const publicKey = vapid.public_key;
  if (!vapid.enabled || publicKey === null || publicKey === "")
    return { state: "unavailable" };
  const key = keyBytes(publicKey);
  // Prepare stale local subscriptions before the next click, not during it.
  const oldKey = sub?.options.applicationServerKey;
  if (
    sub &&
    oldKey &&
    !new Uint8Array(oldKey).every(
      (byte, i, old) => old.length === key.length && byte === key[i],
    )
  ) {
    await sub.unsubscribe();
    return { state: "off", manager, key, sub: null };
  }
  return { state: "off", manager, key, sub };
}

export async function readPushSettings() {
  const { devices } = await api("/push/subscriptions", PushDevicesSchema);
  return { devices, browser: await readBrowserPush(devices) };
}

/** Subscribe straight from the click; starting with a fetch loses the gesture in some browsers. */
export async function enablePush({
  manager,
  key,
  sub,
}: Extract<BrowserPush, { state: "off" }>) {
  let subscription: PushSubscription;
  try {
    subscription =
      sub ??
      (await manager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: key,
      }));
  } catch (err) {
    if (Notification.permission === "denied") return;
    if (err instanceof DOMException && err.name === "NotAllowedError")
      throw new Error("Allow notifications when your browser asks.", {
        cause: err,
      });
    throw err;
  }
  const { endpoint, keys } = subscription.toJSON();
  if (
    endpoint === undefined ||
    endpoint === "" ||
    keys?.p256dh === undefined ||
    keys.p256dh === "" ||
    keys.auth === undefined ||
    keys.auth === ""
  )
    throw new Error("The browser returned an incomplete subscription.");
  await api("/push/subscriptions", PushResultSchema, {
    method: "POST",
    body: {
      endpoint,
      keys: { p256dh: keys.p256dh, auth: keys.auth },
      label: deviceLabel(),
    },
  });
}

export async function disablePush(sub: PushSubscription): Promise<void> {
  await api("/push/subscriptions/delete", PushResultSchema, {
    method: "POST",
    body: { endpoint: sub.endpoint },
  });
  await sub.unsubscribe();
}

export async function sendTestPush(sub: PushSubscription): Promise<PushResult> {
  const result = await api("/push/test", PushResultSchema, {
    method: "POST",
    body: { endpoint: sub.endpoint },
  });
  if ((result.removed ?? 0) > 0) await sub.unsubscribe();
  return result;
}
