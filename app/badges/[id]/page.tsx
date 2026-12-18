import type { Metadata } from "next";

import { cairoDate } from "@/lib/format/cairo-datetime";
import { loadPublicBadge } from "@/lib/badges/issue";
import { BADGE_ACHIEVEMENTS, badgeSigningKey, verifyBadgeJwt } from "@/lib/badges/open-badges";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { follow: false, index: false, nocache: true },
  title: "Badge check — Sato Pharma",
};

/**
 * The page a Sato Pharma Open Badge opens (owner, 15 Dec 2026: "Open Badges 3.0"). PUBLIC, outside both
 * shells, like the receipt check: a badge is meant to be shown to anyone, and this page checks its
 * signature against Sato Pharma's key every time it is opened. It shows only what the badge itself carries.
 */
export default async function BadgeCheckPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const badge = await loadPublicBadge(id);
  const key = badgeSigningKey();
  const check = badge && key ? verifyBadgeJwt(badge.jwt, key.publicJwk) : null;
  const genuine = Boolean(badge && !badge.revokedAt && check?.ok);

  const verdict = !badge
    ? { tone: "border-rose-700 text-rose-800", title: "No such badge", body: "This link does not match any badge Sato Pharma has issued." }
    : badge.revokedAt
      ? { tone: "border-rose-700 text-rose-800", title: "This badge was withdrawn", body: "Sato Pharma issued this badge and later withdrew it. It proves nothing." }
      : genuine
        ? { tone: "border-emerald-700 text-emerald-800", title: BADGE_ACHIEVEMENTS[badge.achievement]?.name ?? "Sato Pharma badge", body: `Awarded to ${badge.recipientName} on ${cairoDate(badge.issuedAt)}.` }
        : { tone: "border-amber-700 text-amber-800", title: "This badge could not be checked", body: "Its signature could not be confirmed against Sato Pharma's key right now. Do not rely on it until it checks." };

  return (
    <main className="mx-auto max-w-xl bg-white px-4 py-8 text-slate-900">
      <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">Sato Pharma · Badge check</p>
      <section className={`mt-3 border-l-4 bg-white px-4 py-3 ${verdict.tone}`}>
        <h1 className="break-words text-[20px] font-black leading-tight">{verdict.title}</h1>
        <p className="mt-2 break-words text-[14px] text-slate-700">{verdict.body}</p>
        {genuine && badge ? <p className="mt-2 break-words text-[13px] text-slate-700">{badge.title}</p> : null}
      </section>
      {genuine && badge ? (
        <>
          <p className="mt-4 break-words text-[12px] text-slate-500">
            {BADGE_ACHIEVEMENTS[badge.achievement]?.criteria} Signed by Sato Pharma as an Open Badges 3.0 credential; the
            signature was checked when this page opened.
          </p>
          <div className="mt-4 flex flex-wrap gap-4 text-[13px] font-bold">
            <a className="text-slate-900 underline" href={`/api/public/badges/${badge.id}?format=jwt`}>
              Download the badge
            </a>
            <a className="text-slate-900 underline" href={`/api/public/badges/${badge.id}`}>
              See the credential
            </a>
          </div>
        </>
      ) : null}
    </main>
  );
}
