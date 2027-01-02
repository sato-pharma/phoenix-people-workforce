"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

import type { FinoApi, startFino as StartFinoFunction } from "@/components/fino/fino-engine";
import { finoGround } from "@/lib/fino/ground";
import type { BellNotice } from "@/lib/fino/notices";
import type { FinoAnswer, FinoStart } from "@/lib/fino/types";
import { subscribePulseNotices } from "@/lib/session-pulse-store";

/**
 * Where Fino lives on a page (owner, 27 Dec 2026). The shell draws this for the people he is on for
 * (`src/lib/fino/access.ts`); every door he calls asks that again on the server.
 *
 * He never slows a page down: nothing of him is asked for until the page has loaded and the browser is idle. If
 * anything of his fails, he is simply not there, and the page is untouched.
 */

type StartFino = typeof StartFinoFunction;

/** His drawings never change under one address: a new set goes in a new folder (`headers()` in next.config.ts). */
const ART = "/fino/art";
const OFF = "fino:off";

async function ask<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/fino/${path}`, body === undefined
    ? { cache: "no-store" }
    : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" }, keepalive: true, method: "POST" });
  if (!response.ok) throw new Error(`Fino: ${path.split("?")[0]} answered ${response.status}`);
  const said = (await response.json()) as T;
  // Switched off for this rep, on this page already open or before it: he leaves (src/lib/fino/switch.ts).
  if (said && typeof said === "object" && "off" in said) {
    window.dispatchEvent(new Event(OFF));
    throw new Error("Fino is switched off for this person.");
  }
  return said;
}

const api: FinoApi = {
  answer: (id) => ask<FinoAnswer>(`answer?question=${encodeURIComponent(id)}`),
  ask: (question, ar, typed) => ask<FinoAnswer>("answer", { ar, question, typed }),
  mean: (text, guesses) => ask("mean", { guesses, text }),
  missed: async (text) => void (await ask("missed", { text })),
  rate: async (rating) => void (await ask("rating", rating)),
  save: async (ids) => void (await ask("saved", { ids })),
  seen: async (what) => void (await ask("seen", { what })),
  // The bell's own door: what is opened from his box is opened on the bell.
  read: async (id) =>
    void (await fetch("/api/notifications/in-app", { body: JSON.stringify({ id }), headers: { "Content-Type": "application/json" }, keepalive: true, method: "PATCH" })),
};

/** View as Seat is only a look: the stars and the kept questions work on the screen and are sent nowhere. */
const looking: FinoApi = { ...api, ask: (id) => api.answer(id), mean: async () => ({ id: null, read: false }), missed: async () => {}, rate: async () => {}, read: async () => {}, save: async () => {}, seen: async () => {} };

function whenIdle(run: () => void): () => void {
  let stop = () => {};
  const idle = () => {
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(run, { timeout: 4000 });
      stop = () => window.cancelIdleCallback(id);
    } else {
      const id = window.setTimeout(run, 1200);
      stop = () => window.clearTimeout(id);
    }
  };
  if (document.readyState === "complete") idle();
  else {
    window.addEventListener("load", idle, { once: true });
    stop = () => window.removeEventListener("load", idle);
  }
  return () => stop();
}

/** `pages`: the frame's own menu, where the server's list of pages is not the person's. */
export function FinoHost({ pages }: { pages?: FinoStart["pages"] }) {
  const place = useRef<HTMLDivElement>(null);
  const menu = useRef(pages);
  useEffect(() => {
    menu.current = pages;
  }, [pages]);
  const router = useRouter();
  const go = useRef<(href: string) => void>(() => {});
  useEffect(() => {
    go.current = (href) => router.push(href);
  }, [router]);

  useEffect(() => {
    const host = place.current;
    if (!host) return;
    let gone = false;
    let fino: ReturnType<StartFino> | null = null;
    let look: number | undefined;
    let bell = () => {};
    let stopSpecialWatching = () => {};
    const leave = () => {
      gone = true;
      window.clearInterval(look);
      bell();
      stopSpecialWatching();
      fino?.destroy();
      fino = null;
      if (host.shadowRoot) host.shadowRoot.innerHTML = "";
    };
    window.addEventListener(OFF, leave);

    const cancel = whenIdle(() => {
      void (async () => {
        try {
          const [{ startFino }, { FINO_FRAME, FINO_STYLE }, start] = await Promise.all([
            import("@/components/fino/fino-engine"),
            import("@/components/fino/fino-look"),
            ask<FinoStart>("start"),
          ]);
          if (gone) return;
          // One shadow root for the life of the element; a second run of this effect fills it afresh.
          const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
          const sheet = new CSSStyleSheet();
          sheet.replaceSync(FINO_STYLE);
          root.adoptedStyleSheets = [sheet];
          root.innerHTML = FINO_FRAME;
          const bird = (fino = startFino({ api: start.keeps ? api : looking, art: ART, go: (href) => go.current(href), root, start: { ...start, pages: menu.current ?? start.pages } }));
          // Only the authorized session revalidates. Do not cache or request this for standard Fino.
          const hasSpecial = Boolean(start.special);
          delete start.special;
          if (hasSpecial) {
            let ended = false;
            let checking = false;
            let channel: BroadcastChannel | null = null;
            try { if (typeof BroadcastChannel === "function") channel = new BroadcastChannel("phoenix-auth-session"); } catch { /* focus revalidation remains active */ }
            const stop = () => {
              if (ended) return;
              ended = true;
              bird.disableSpecial();
              window.clearInterval(recheck);
              channel?.close();
            };
            const validate = async () => {
              if (ended || checking || document.hidden || !document.hasFocus()) return;
              checking = true;
              bird.pauseSpecial();
              try {
                const result = await ask<{ allowed: boolean }>("special");
                if (!result.allowed) stop();
                else if (!ended && !gone) bird.resumeSpecial();
              } catch { stop(); }
              finally { checking = false; }
            };
            const pause = () => bird.pauseSpecial();
            const visibility = () => { if (document.hidden) pause(); else void validate(); };
            const recheck = window.setInterval(() => void validate(), 300_000);
            window.addEventListener("blur", pause);
            window.addEventListener("focus", validate);
            window.addEventListener("pagehide", stop);
            window.addEventListener("fino:session-ended", stop);
            document.addEventListener("visibilitychange", visibility);
            if (channel) channel.onmessage = (event) => { if (event.data === "signed-out") stop(); };
            stopSpecialWatching = () => {
              stop();
              window.removeEventListener("blur", pause);
              window.removeEventListener("focus", validate);
              window.removeEventListener("pagehide", stop);
              window.removeEventListener("fino:session-ended", stop);
              document.removeEventListener("visibilitychange", visibility);
            };
          }
          const ground = () => {
            if (!document.hidden) bird.ground(finoGround(host));
          };
          ground();
          look = window.setInterval(ground, 700);
          // The list the bell itself is drawn from, about once a minute: no request of his own.
          if (start.questions.some((question) => question.id === "bell")) {
            bell = subscribePulseNotices((notices) => {
              if (Array.isArray(notices.data)) bird.notices(notices.data as BellNotice[]);
            });
          }
        } catch (error) {
          if (gone) return;
          // Not an error of the page: he is a guest on it. The server's own faults are filed by its routes.
          console.warn("Fino did not start.", error);
        }
      })();
    });

    return () => {
      gone = true;
      cancel();
      window.removeEventListener(OFF, leave);
      window.clearInterval(look);
      bell();
      stopSpecialWatching();
      fino?.destroy();
      if (host.shadowRoot) host.shadowRoot.innerHTML = "";
    };
  }, []);

  return <div data-fino="" ref={place} style={{ visibility: "hidden" }} />;
}
