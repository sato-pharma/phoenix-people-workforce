import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { PremiumLoginPage } from "@/components/auth/premium-login-page";
import { ForgetInstantOpenCopy } from "@/components/phoenix-crm/instant-open-visits";
import { systemAssets, systemDeployment, systemIdentity } from "@/config/system-settings";
import { resolveLandingPathForRole } from "@/lib/auth/landing";
import { safeReturnUrl } from "@/lib/auth/safe-return-url";
import { resolveAccessContextFromPage } from "@/lib/auth/server";

const SHARED_LINK_WORDS = "The workforce system of Sato Pharma.";

// What a chat shows when somebody sends the Phoenix link, which opens here for anybody not signed in: the owner's own
// picture (25 Dec 2026). It stays on THIS page and never in the root layout, or every offer and shared link would carry
// it too. A chat fetches the picture from outside, so its address is always production's.
export const metadata: Metadata = {
  title: systemIdentity.appName,
  metadataBase: new URL(systemDeployment.productionUrl),
  openGraph: {
    description: SHARED_LINK_WORDS,
    images: [{ alt: systemIdentity.appName, height: 630, url: systemAssets.sharedLink, width: 1200 }],
    siteName: systemIdentity.appName,
    title: systemIdentity.appName,
    type: "website",
  },
  twitter: { card: "summary_large_image", description: SHARED_LINK_WORDS, images: [systemAssets.sharedLink], title: systemIdentity.appName },
};

export const dynamic = "force-dynamic";

type LoginPageProps = {
  searchParams?: Promise<{
    error?: string | string[];
    reason?: string | string[];
    returnUrl?: string | string[];
  }>;
};

function firstSearchParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

async function resolveSessionRedirectRole() {
  const access = await resolveAccessContextFromPage();
  return access.loginId ? access.role : null;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const reason = firstSearchParam(params?.reason);
  const error = firstSearchParam(params?.error);
  const returnUrl = safeReturnUrl(firstSearchParam(params?.returnUrl));
  const shouldRenderLogin = reason === "session-timeout" || Boolean(error);

  if (!shouldRenderLogin) {
    const role = await resolveSessionRedirectRole();
    if (role) {
      redirect(returnUrl ?? resolveLandingPathForRole(role));
    }
  }

  // Every sign-in and every sign-out passes this page, so no saved copy of the last person's Visits outlives it
  // (src/lib/phoenix-crm/instant-open.ts).
  return (
    <>
      <ForgetInstantOpenCopy />
      <PremiumLoginPage returnUrl={returnUrl ?? undefined} />
    </>
  );
}
