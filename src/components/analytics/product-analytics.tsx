"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import {
  buildPostHogOptions,
  mayCaptureEvents,
  mayRecordSession,
  roleProperties,
  scrubEventProperties,
} from "@/lib/analytics/product-analytics";

// PostHog in the browser. Every rule it follows is in src/lib/analytics/product-analytics.ts; this file
// only loads the library (on first use, never in the main bundle), starts it once, and turns the session
// recording on or off as the page changes. With no key it renders nothing and loads nothing.

type PostHogClient = typeof import("posthog-js").default;

let client: PostHogClient | null = null;
let starting: Promise<PostHogClient | null> | null = null;
const readyListeners = new Set<() => void>();

function start(projectKey: string, role: string | null, pathname: string): Promise<PostHogClient | null> {
  if (starting) return starting;
  starting = import("posthog-js")
    .then(({ default: posthog }) => {
      posthog.init(projectKey, {
        ...buildPostHogOptions({ role, pathname }),
        before_send: (event) => {
          if (!event) return null;
          if (!mayCaptureEvents(role)) return null;
          event.properties = scrubEventProperties(event.properties ?? {}) as typeof event.properties;
          if (event.$set) delete event.$set;
          if (event.$set_once) delete event.$set_once;
          return event;
        },
      });
      posthog.register(roleProperties(role));
      posthog.setPersonPropertiesForFlags(roleProperties(role), true);
      client = posthog;
      for (const listener of readyListeners) listener();
      return posthog;
    })
    .catch(() => {
      // Analytics must never disturb the page.
      starting = null;
      return null;
    });
  return starting;
}

export function ProductAnalytics({ projectKey, role }: { projectKey: string | null; role: string | null }) {
  const pathname = usePathname() ?? "/";

  useEffect(() => {
    if (!projectKey) return;
    void start(projectKey, role, pathname).then((posthog) => {
      if (!posthog) return;
      try {
        if (mayRecordSession(role, pathname)) posthog.startSessionRecording();
        else posthog.stopSessionRecording();
      } catch {
        // Analytics must never disturb the page.
      }
    });
  }, [projectKey, role, pathname]);

  return null;
}

/**
 * A per-role feature switch set in PostHog. `fallback` until the switches load, and always with no key
 * or when PostHog cannot be reached — so a switch must default to the behaviour that is safe today.
 */
export function useFeatureSwitch(key: string, fallback = false): boolean {
  const [value, setValue] = useState(fallback);

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    const attach = () => {
      if (!client) return;
      unsubscribe = client.onFeatureFlags(() => {
        const answer = client?.isFeatureEnabled(key);
        setValue(typeof answer === "boolean" ? answer : fallback);
      });
    };
    if (client) attach();
    else readyListeners.add(attach);
    return () => {
      readyListeners.delete(attach);
      unsubscribe?.();
    };
  }, [key, fallback]);

  return value;
}
