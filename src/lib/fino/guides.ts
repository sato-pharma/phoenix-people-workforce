/**
 * Which how-to pages this person is offered, and one of them as an answer. Server only. A Support page is shown only while
 * the owner's approval of that exact text stands (`liveSupportGuides`), as in Support's own chat.
 */
import type { AccessContext } from "@/lib/auth/permissions";
import { isPageFencedForRole } from "@/lib/auth/seat-page-fences";
import type { SupportGuide, SupportGuideApprovals } from "@/lib/support-bot/guides";

import { guideAnswer } from "./guide-text.ts";
import { HOW, howKey, NOT_HERE } from "./how.ts";
import { OWN_GUIDES } from "./own-guides.ts";
import { inPortal, type Ask } from "./people.ts";
import type { FinoAnswer, FinoQuestion } from "./types.ts";

type Live = { approvals: SupportGuideApprovals; guides: SupportGuide[] };

async function liveGuides(): Promise<Live> {
  const [{ liveSupportGuides }, { loadSupportGuideApprovals }] = await Promise.all([import("@/lib/support-bot/guides"), import("@/lib/support-bot/owner-store")]);
  const approvals = await loadSupportGuideApprovals();
  return { approvals, guides: [...OWN_GUIDES, ...liveSupportGuides(approvals)] };
}

/** The fingerprint is asked of the reps the owner chose, or of all: nobody else is told of a button they have never seen. */
async function isAskedForAFingerprint(access: AccessContext): Promise<boolean> {
  const [{ loadPhoenixCrmConfig }, { crmLockCovers }] = await Promise.all([import("@/lib/phoenix-crm/server/settings"), import("@/lib/phoenix-crm/lock-rules")]);
  const lock = (await loadPhoenixCrmConfig().catch(() => null))?.lock;
  return lock !== undefined && crmLockCovers(lock, { asThemselves: true, holdsTerritory: true, hrId: access.hrId ?? "" });
}

/** The guide is about a page of this person's own seat. The owner reads them all, to see what each job is told. */
async function mayRead(access: AccessContext, guide: SupportGuide, line: string | null): Promise<boolean> {
  const entry = HOW[guide.key];
  if (!entry || NOT_HERE.includes(guide.key)) return false;
  if (access.role === "Super Admin" || entry.for === "everybody") return true;
  if (!inPortal(access)) return false;
  if (entry.for !== "portal" && !(entry.for as readonly string[]).includes(access.role)) return false;
  if (entry.line === "cns" && !/cns/i.test(line ?? "")) return false;
  if (entry.lock && !(await isAskedForAFingerprint(access))) return false;
  if (!guide.path) return true;
  if (isPageFencedForRole(access.role, guide.path)) return false;
  const [{ resolveModuleLocksForAccess }, { resolveLockedModuleForPath }] = await Promise.all([import("@/lib/auth/module-locks"), import("@/lib/navigation/module-catalog")]);
  const locks = await resolveModuleLocksForAccess(access);
  return !locks.length || !resolveLockedModuleForPath(guide.path, locks.map((lock) => lock.moduleKey));
}

const pathFor = (access: AccessContext, guide: SupportGuide): string => (inPortal(access) || guide.path === "/login" ? guide.path ?? "" : "");

/** The guides as his box lists them. `p` is filled in the browser, from the person's own menu. */
export async function guidesFor(access: AccessContext, line: string | null): Promise<FinoQuestion[]> {
  const { guides } = await liveGuides();
  const allowed = await Promise.all(guides.map((guide) => mayRead(access, guide, line)));
  return guides.filter((_, index) => allowed[index]).map((guide) => ({ ar: guide.title.ar, href: pathFor(access, guide), i: "circle-help", id: `@${howKey(guide.key)}`, k: HOW[guide.key].k, p: "", section: "how" as const, t: guide.title.en }));
}

/** One guide, or null when it is not this person's or its text waits for the owner. */
export async function answerGuide({ access }: Ask, key: string, line: string | null): Promise<FinoAnswer | null> {
  const { approvals, guides } = await liveGuides();
  const guide = guides.find((entry) => howKey(entry.key) === key);
  if (!guide || !(await mayRead(access, guide, line))) return null;
  // The owner's own edit of a text, when he made one, is the text.
  const approval = approvals.get(guide.key);
  const { supportGuideEditProblems } = await import("@/lib/support-bot/guides");
  const edited = (language: "ar" | "en", own: string | null | undefined) => (own?.trim() && !supportGuideEditProblems(guide, language, own).length ? own.trim() : guide.body[language]);
  // Signing in is behind them already: a page to open would only be the one that signs them out.
  const href = pathFor(access, guide);
  return guideAnswer({
    body: { ar: edited("ar", approval?.bodyAr), en: edited("en", approval?.bodyEn) },
    href: href === "/login" ? null : href || null,
    title: guide.title,
  });
}
