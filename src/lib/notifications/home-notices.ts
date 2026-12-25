import { cache } from "react";

import { assertPermission, type AccessContext } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { shouldShowPushOptInNudge } from "@/lib/notifications/push-opt-in-nudge-rules";
import { getNotificationSettings, type NotificationSettings } from "@/lib/notifications/settings";
import { shouldShowTelegramHomeCard } from "@/lib/notifications/telegram-home-card-rules";

/**
 * THE HOME PAGE'S TWO NOTICES ARE ON THE PAGE WHEN IT OPENS, OR NOT AT ALL THIS VISIT (owner, 25 Dec 2026:
 * "fix the notices").
 *
 * The push card and the Telegram card used to ask the server about the person after the page was already on
 * his screen, then squeeze in under the banner and push everything below them down (110 px, two seconds in).
 * Now the page asks while it prepares itself, beside its own reads. An answer that is not here when the rest
 * of the page is ready is dropped: neither card is urgent, and his next visit asks again.
 */

/** Which of the two this person is asked. */
export type HomeNotices = { push: boolean; telegram: boolean };

export const NOBODY_ASKED: HomeNotices = { push: false, telegram: false };

/** The longest a page that is otherwise ready waits for the answer. */
export const HOME_NOTICES_LIMIT_MS = 200;

/** The two rules, on the person's stored settings. Only the server knows a test account. */
export function homeNoticesFor(settings: NotificationSettings, isTestAccount: boolean): HomeNotices {
  const modulePreferences = settings.preferences.modulePreferences;
  return {
    push: shouldShowPushOptInNudge({
      deviceCount: settings.push.deviceCount,
      lastDroppedSubscribedAt: settings.push.lastDroppedSubscribedAt,
      modulePreferences,
    }),
    telegram: shouldShowTelegramHomeCard({ isTestAccount, modulePreferences, telegramStatus: settings.telegram.status }),
  };
}

async function askAbout(access: AccessContext): Promise<HomeNotices> {
  await assertPermission(access, "employee_profile", "read");
  return homeNoticesFor(await getNotificationSettings(access), Boolean(access.testPersona));
}

/**
 * The signed-in person's answer: one read per request, whoever asks. A home page calls it on its first lines
 * (`void readHomeNotices()`) so it runs beside the page's own reads. It never rejects: somebody we cannot read
 * is asked nothing, rather than nagged about what he already has.
 */
export const readHomeNotices = cache(async (): Promise<HomeNotices> => {
  try {
    return await askAbout(await resolveAccessContextFromPage());
  } catch {
    return NOBODY_ASKED;
  }
});

/** The answer if it is here within `limitMs`, else nobody is asked this visit. */
export async function homeNoticesInTime(read: Promise<HomeNotices>, limitMs: number = HOME_NOTICES_LIMIT_MS): Promise<HomeNotices> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLate = new Promise<HomeNotices>((resolve) => {
    timer = setTimeout(() => resolve(NOBODY_ASKED), limitMs);
  });
  try {
    return await Promise.race([read, tooLate]);
  } finally {
    clearTimeout(timer);
  }
}
