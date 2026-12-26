import type { Metadata } from "next";
import { preload } from "react-dom";

import { BadgeCertificate, BadgeNotice } from "@/components/badges/badge-certificate";
import { systemDeployment } from "@/config/system-settings";
import { splitBadgeTitle } from "@/lib/badges/badge-day";
import { loadPublicBadge } from "@/lib/badges/issue";
import { BADGE_ACHIEVEMENTS, badgeSigningKey, badgeUrls, verifyBadgeJwt } from "@/lib/badges/open-badges";
import { cairoDate } from "@/lib/format/cairo-datetime";

export const dynamic = "force-dynamic";

// A page people outside open: Sato Pharma's own icon and name on the tab, as on the joining form.
export const metadata: Metadata = {
  appleWebApp: { title: "Sato Pharma" },
  icons: { apple: "/brand/sato-pharma-logo-on-light.png", icon: "/brand/sato-pharma-logo-on-light.svg" },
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
  if (!badge) return <BadgeNotice body="This link does not match any badge Sato Pharma has issued." title="No such badge" tone="refused" />;
  if (badge.revokedAt) return <BadgeNotice body="Sato Pharma issued this badge and later withdrew it. It proves nothing." title="This badge was withdrawn" tone="refused" />;

  const key = badgeSigningKey();
  if (!key || !verifyBadgeJwt(badge.jwt, key.publicJwk).ok) {
    return <BadgeNotice body="Its signature could not be confirmed against Sato Pharma's key right now. Do not rely on it until it checks." title="This badge could not be checked" tone="unsure" />;
  }

  preload("/fonts/pinyon-script.woff2", { as: "font", crossOrigin: "anonymous", type: "font/woff2" });
  const { day, name } = splitBadgeTitle(badge.title);
  return (
    <BadgeCertificate
      achievement={BADGE_ACHIEVEMENTS[badge.achievement]?.name ?? "Sato Pharma badge"}
      criteria={BADGE_ACHIEVEMENTS[badge.achievement]?.criteria ?? ""}
      day={day}
      dayLabel={badge.achievement === "training-passed" ? "Passed" : "Completed"}
      downloadHref={`/api/public/badges/${badge.id}?format=jwt`}
      issued={cairoDate(badge.issuedAt)}
      pageUrl={badgeUrls(systemDeployment.productionUrl).credential(badge.id)}
      recipientName={badge.recipientName}
      recordHref={`/api/public/badges/${badge.id}`}
      signature={badge.jwt.slice(badge.jwt.lastIndexOf(".") + 1)}
      title={name}
    />
  );
}
