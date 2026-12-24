/**
 * What every part of the Telegram Mini App shares in the browser: Telegram's signed identity, the two
 * documented ways to talk to Telegram, and one POST that carries that identity in its body.
 *
 * No Telegram script is loaded — the page reads the fragment itself and tells Telegram it is ready
 * through the two documented bridges (the phone apps' TelegramWebviewProxy, the web client's
 * postMessage), so the site policy gains no third-party script for it.
 */
import type { AskUploadKind } from "@/lib/notifications/telegram-mini-app/ask";

const STORAGE_KEY = "phx-telegram-mini-app-init";
const TELEGRAM_WEB_ORIGIN = "https://web.telegram.org";

type TelegramWindow = Window & {
  Telegram?: { WebApp?: { initData?: string } };
  TelegramWebviewProxy?: { postEvent?: (event: string, data: string) => void };
};

export type AskForm = "leave" | "excuse";

/** The form a "/leave" or "/excuse" button asked for. Read before the address is tidied. */
export function readAskedForm(): AskForm | null {
  const asked = new URLSearchParams(window.location.search).get("ask");
  return asked === "leave" || asked === "excuse" ? asked : null;
}

export function readInitData(): string {
  const fromHash = new URLSearchParams(window.location.hash.replace(/^#/, "")).get("tgWebAppData") ?? "";
  if (fromHash) {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, fromHash);
    } catch {
      // A webview without storage still works until it is reloaded.
    }
    window.history.replaceState(null, "", window.location.pathname);
    return fromHash;
  }
  const fromSdk = (window as TelegramWindow).Telegram?.WebApp?.initData ?? "";
  if (fromSdk) return fromSdk;
  try {
    return window.sessionStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function tellTelegram(event: "web_app_ready" | "web_app_expand" | "web_app_close") {
  const win = window as TelegramWindow;
  try {
    win.TelegramWebviewProxy?.postEvent?.(event, "");
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(JSON.stringify({ eventData: {}, eventType: event }), TELEGRAM_WEB_ORIGIN);
    }
  } catch {
    // Outside Telegram there is nobody to tell.
  }
}

export type PostAnswer = { ok: boolean; status: number; data: Record<string, unknown> };

/** `outlive`: the call is finished by the browser even when the window is closed on it. */
export async function postJson(path: string, body: Record<string, unknown>, outlive = false): Promise<PostAnswer> {
  const response = await fetch(path, {
    body: JSON.stringify(body),
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    keepalive: outlive,
    method: "POST",
  });
  const data = ((await response.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return { data, ok: response.ok && data.ok === true, status: response.status };
}

export function messageOf(data: Record<string, unknown>, fallback: string): string {
  return typeof data.message === "string" && data.message.trim() ? data.message : fallback;
}

/**
 * The upload slots a form has filled and Phoenix has not taken or cleared yet. A sick note must not stay
 * behind because the third photo failed, so whatever is still loose is given back: before the next try, on
 * Back, and when the window closes. Never while a request naming them is on its way, which clears them itself.
 */
export function createUploadSlots(giveBack: (paths: string[]) => Promise<boolean>) {
  let loose: string[] = [];
  let asking = false;
  return {
    answered: () => {
      asking = false;
    },
    asking: () => {
      asking = true;
    },
    discard: async () => {
      if (asking || loose.length === 0) return;
      const paths = loose.splice(0, 50);
      if (!(await giveBack(paths).catch(() => false))) loose = [...paths, ...loose];
    },
    filed: () => {
      asking = false;
      loose = [];
    },
    minted: (path: string) => {
      loose.push(path);
    },
  };
}

export async function giveBackUploads(initData: string, paths: string[]): Promise<boolean> {
  return (await postJson("/api/telegram/mini-app/discard-uploads", { initData, paths }, true)).ok;
}

/** Streams one picked file into this person's own upload slot; answers what the request then names it by. */
export async function uploadPickedFile(
  initData: string,
  file: File,
  uploadKind: AskUploadKind,
  onSlot: (path: string) => void,
): Promise<{ name: string; path: string; type: string }> {
  const slot = await postJson("/api/telegram/mini-app/upload-url", { fileName: file.name, initData, uploadKind });
  const signedUrl = typeof slot.data.signedUrl === "string" ? slot.data.signedUrl : "";
  const path = typeof slot.data.path === "string" ? slot.data.path : "";
  if (!slot.ok || !signedUrl || !path) throw new Error(messageOf(slot.data, `${file.name} could not be uploaded. Try again.`));
  // Before the bytes go: an upload cut off half way can still have been stored.
  onSlot(path);
  const put = await fetch(signedUrl, {
    body: file,
    headers: { "content-type": file.type || "application/octet-stream", "x-upsert": "false" },
    method: "PUT",
  });
  if (!put.ok) throw new Error(`${file.name} could not be uploaded. Try again.`);
  return { name: file.name, path, type: file.type };
}
