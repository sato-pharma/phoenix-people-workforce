import { Suspense } from "react";

import { AdminScoreboard } from "@/components/admin/command-center/admin-scoreboard";
import { CommandCenterLater, CommandCenterLaterSkeleton } from "@/components/admin/command-center/command-center-later";
import {
  ClosingAndMoney,
  CommandCenterFrame,
  PlacesToGo,
  SeatBoardSection,
  WaitingBand,
} from "@/components/admin/command-center/command-center-page";
import { PushOptInNudge } from "@/components/notifications/push-opt-in-nudge";
import { TelegramHomeCard } from "@/components/notifications/telegram-home-card";
import { PhoenixIdentityStrip } from "@/components/phoenix-signature-card/PhoenixIdentityStrip";
import { adminScoreboardKpis, loadAdminCommandCenterBoard } from "@/lib/admin/command-center-board";
import type { SystemAdminOverviewData } from "@/lib/admin/system-overview";
import type { AccessContext } from "@/lib/auth/permissions";
import { cairoTodayIso } from "@/lib/crm/dates";

/**
 * What the identity strip needs. A narrowed shape rather than `ViewerIdentity` itself, matching
 * `HrCommandCenterIdentity` on the HR overview — the two pages want the same four fields and
 * nothing else from the auth module.
 */
export type SystemAdminOverviewIdentity = {
  displayName: string;
  employeeCode: string | null;
  photoUrl: string | null;
  /** The seat's JOB TITLE, already resolved — never the raw permission key. */
  roleLabel: string;
};

/**
 * The Super Admin's Command Center.
 *
 * Until 24 Dec 2026 this was the CEO's board with the Finance bands, the team reports and the system
 * tools stacked under it: sixteen sections of one weight, twenty-two cards that said only "Open", and
 * the urgent rows printed last. The owner asked to see it visibly new ("show me a visibly new Command
 * Center design"), so it is a page of its own now, in one order: what waits for him, the company seat by
 * seat, the closed month and money, the field and today, and every door the old cards opened, once.
 *
 * The figures are the same functions as before (`getSystemAdminOverviewData`, `getCeoLandingDeferred`),
 * so this page and the CEO's cannot disagree. The CEO, SFE and Finance boards are untouched.
 *
 * There is no payroll figure of the VIEWER'S own anywhere on it, per the standing rule for every
 * overview and landing page. Company aggregates are what a system administrator is here to watch.
 */
export async function SystemAdminOverview({
  access,
  data,
  identity,
}: {
  access: AccessContext;
  data: SystemAdminOverviewData;
  /** The signed-in seat, from the same source as the topbar chip, so the two cannot disagree. */
  identity: SystemAdminOverviewIdentity;
}) {
  const { ceo, finance } = data;
  const published = ceo.publishedSales;
  const board = await loadAdminCommandCenterBoard(access, ceo.adminSignals, published);
  return (
    <>
      {/* THE IDENTITY STRIP, AND TALENT ACQUISITION'S SCOREBOARD IN ITS RESERVE (owner, 24 Dec 2026: "make
          the admin identity banner like the TA current identity banner"). The strip itself is the one the HR
          landings wear, untouched; the scoreboard is her component with this seat's three figures.

          /admin and the HR landings wear the STRIP. The CEO, SFE and Finance boards wear the original BAND
          (`CeoHeroIdentity`), his ruling of 6 Sep 2026. Never draw both here:
          tests/admin-landing-identity-strip.test.ts pins the split in both directions. */}
      <PhoenixIdentityStrip
        employeeCode={identity.employeeCode}
        name={identity.displayName}
        photoSrc={identity.photoUrl}
        reserve={<AdminScoreboard kpis={adminScoreboardKpis(board.seats, published)} />}
        title={identity.roleLabel}
      />
      <PushOptInNudge />
      <TelegramHomeCard />
      <CommandCenterFrame>
        <WaitingBand board={board} data={ceo} />
        <SeatBoardSection data={ceo} published={published} seats={board.seats} />
        <ClosingAndMoney finance={finance} now={Date.parse(ceo.generatedAt)} published={published} />
        <Suspense fallback={<CommandCenterLaterSkeleton />}>
          <CommandCenterLater access={access} data={ceo} />
        </Suspense>
        <PlacesToGo todayIso={cairoTodayIso()} />
      </CommandCenterFrame>
    </>
  );
}
