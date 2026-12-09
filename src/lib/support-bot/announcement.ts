// Phoenix Support — the one announcement that tells every employee the bot exists (owner, 9 Dec 2026:
// "Release the announcement", after four reps pressed Get help and none of them reached the bot).
//
// Pure: the text, its fingerprint, the switch that releases it and the order people are sent it in. The
// sender is announcement-live.ts, run by the Phoenix Support watch.
//
// 🔒 IT GOES TO NOBODY UNTIL THE OWNER APPROVED THIS EXACT TEXT. The switch is the `announcement` row of
// `support_bot_settings`, and it releases the text only when the row names this text's fingerprint and a
// ceiling of people (`maxPeople`) at least as large as the audience the sender reads. Rewrite one word below
// and the fingerprint moves, so the row no longer matches and the announcement waits for him again; an
// audience larger than the ceiling he saw is refused whole, never sent in part. Absent, unreadable, or any
// other shape is OFF.
//
// 🔒 HIS NEVER-BULK-EMAIL RULE STILL STANDS. This is the one exception he chose in his own words (bell and
// phone, the Telegram notification bot and work email, 6 Dec and 9 Dec 2026). It is sent one person at a
// time, a few each fire, in the bot's own working hours, and each person once: a second release of the same
// text reaches nobody twice (the notification's own key), and the row is stamped finished when the last
// person has it.

import { createHash } from "node:crypto";

/** The `support_bot_settings` row that releases the announcement. */
export const SUPPORT_ANNOUNCEMENT_SETTING = "announcement";
/** The first part of every key it is sent under — its own, so no other announcement can ever collide with it. */
export const SUPPORT_ANNOUNCEMENT_EVENT = "phoenix_support_announcement";
/** The notification's module and event type: the existing system announcement and its policy row (`system.announcement`). */
export const SUPPORT_ANNOUNCEMENT_MODULE = "system";
export const SUPPORT_ANNOUNCEMENT_EVENT_TYPE = "announcement";
/** The portal page that opens the bot already knowing who the person is. */
export const SUPPORT_PORTAL_PAGE = "/employee-portals/phoenix-support";
/** At most this many people a fire: four fires an hour reach the whole company in about two hours. */
export const SUPPORT_ANNOUNCEMENT_PER_FIRE = 15;
/** A fire stops after this many failed sends: a provider that is unwell is not asked fifteen times. */
export const SUPPORT_ANNOUNCEMENT_FAILURES_PER_FIRE = 3;
/** His four channels, each in its own words (6 Dec 2026). */
export const SUPPORT_ANNOUNCEMENT_CHANNELS = ["in_app", "push", "telegram", "email"] as const;

/**
 * The words people read, English then Arabic in one message. Every name quoted here is a label the screens
 * print: "Phoenix Support" in the menu, "Open Phoenix Support" on its page, START in Telegram.
 */
export const SUPPORT_ANNOUNCEMENT = {
  message: [
    "Stuck on anything in Phoenix: signing in, leave, expenses, validating a customer, your customer list? Ask Phoenix Support on Telegram, in Arabic or English, at any time.",
    "How to reach it: in Phoenix, open Phoenix Support in the menu and press Open Phoenix Support. Telegram opens: press START, then write your question. No Telegram on your phone? Install it from Google Play or the App Store first.",
    "It walks you through it step by step. Anything it cannot solve goes straight to Omar Gawish, HR Manager. It never asks for your password.",
    "دعم فينيكس متاح الآن",
    "هل تواجه صعوبة في أي شيء في فينيكس: تسجيل الدخول، الإجازات، المصروفات، تأكيد عميل، قائمة عملائك؟ اسأل دعم فينيكس على تيليجرام، بالعربية أو الإنجليزية، في أي وقت.",
    "للوصول إليه: افتح Phoenix Support من قائمة فينيكس واضغط Open Phoenix Support. سيفتح تيليجرام: اضغط START ثم اكتب سؤالك. إذا لم يكن تيليجرام على هاتفك، ثبّته أولاً من Google Play أو App Store.",
    "يرشدك خطوة بخطوة، وما لا يستطيع حله يصل مباشرة إلى عمر جاويش، مدير الموارد البشرية. ولن يطلب منك كلمة المرور أبداً.",
  ].join("\n\n"),
  title: "Phoenix Support is open",
} as const;

export type SupportAnnouncementText = { message: string; title: string };

/** The first 16 hex of a sha256 over the title and the message: what an approval names. */
export function supportAnnouncementFingerprint(text: SupportAnnouncementText = SUPPORT_ANNOUNCEMENT): string {
  return createHash("sha256").update(`${text.title}\n\n${text.message}`).digest("hex").slice(0, 16);
}

export type SupportAnnouncementSwitch =
  | { maxPeople: number; on: true }
  | { on: false; reason: "different_text" | "finished" | "no_ceiling" | "not_released" };

/** The saved row read against the text in this build. Anything but the exact released shape is OFF. */
export function readSupportAnnouncementSwitch(raw: unknown, fingerprint: string = supportAnnouncementFingerprint()): SupportAnnouncementSwitch {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { on: false, reason: "not_released" };
  const row = raw as Record<string, unknown>;
  if (typeof row.fingerprint !== "string" || !row.fingerprint.trim()) return { on: false, reason: "not_released" };
  if (row.fingerprint.trim() !== fingerprint) return { on: false, reason: "different_text" };
  if (typeof row.finishedAt === "string" && row.finishedAt.trim()) return { on: false, reason: "finished" };
  const max = row.maxPeople;
  if (typeof max !== "number" || !Number.isInteger(max) || max < 1) return { on: false, reason: "no_ceiling" };
  return { maxPeople: max, on: true };
}

/** One person's HR id as every key here writes it. */
export function supportAnnouncementHrId(hrId: string): string {
  return String(hrId ?? "").trim().toUpperCase();
}

/** Every key this text is sent under starts with this. */
export function supportAnnouncementKeyPrefix(fingerprint: string): string {
  return `${SUPPORT_ANNOUNCEMENT_EVENT}:${fingerprint}:`;
}

/** The notification's key for one person: the same person and text can never be sent twice. */
export function supportAnnouncementKey(fingerprint: string, hrId: string): string {
  return `${supportAnnouncementKeyPrefix(fingerprint)}${supportAnnouncementHrId(hrId)}`;
}

/** The HR id inside a key of this text, or null for any other key. */
export function supportAnnouncementHrIdFromKey(key: string, fingerprint: string): string | null {
  const prefix = supportAnnouncementKeyPrefix(fingerprint);
  if (typeof key !== "string" || !key.startsWith(prefix)) return null;
  const hrId = supportAnnouncementHrId(key.slice(prefix.length));
  return hrId || null;
}

/**
 * Who is sent it this fire: the people of the audience who do not have it yet, in HR id order, at most
 * `limit` of them. Each person once, whatever the audience repeats.
 */
export function supportAnnouncementNext(input: { audience: readonly string[]; done: readonly string[]; limit: number }): string[] {
  const done = new Set(input.done.map(supportAnnouncementHrId));
  const waiting = [...new Set(input.audience.map(supportAnnouncementHrId))].filter((hrId) => hrId && !done.has(hrId)).sort();
  return waiting.slice(0, Math.max(0, Math.trunc(input.limit)));
}
