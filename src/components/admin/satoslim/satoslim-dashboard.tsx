import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { BadgeCheck, Banknote, Boxes, ClipboardList, Download, Eye, MessageCircle, MessageSquareReply, PackageCheck, ReceiptText, RotateCcw, ShoppingBag, TrendingUp, TriangleAlert, Users } from "lucide-react";

import { AdminCallout, AdminPageHero, AdminStatCard, AdminTableShell } from "@/components/admin/admin-design-system";
import { SatoslimReturnsUpload } from "./returns-upload";
import { SatoslimTikTokSpendUpload } from "./tiktok-spend-upload";
import { phxButtonGhostClassName, phxButtonPrimaryClassName, phxFieldClassName, phxLabelClassName } from "@/components/ui/form-tokens";
import type { PhoenixRole } from "@/lib/auth/permissions";
import { canAnswerSatoslimComments, canManageSatoslimWhatsApp, canSeeSatoslimAdSpend, canSeeSatoslimMetaHealth, canViewSatoslimChats } from "@/lib/satoslim-orders/access";
import { readSatoslimAdCompareView } from "@/lib/satoslim-orders/meta/ad-compare";
import { readAdCostsOrNull, readSatoslimAdSpendView } from "@/lib/satoslim-orders/meta/ad-spend";
import type { AdSpendView } from "@/lib/satoslim-orders/meta/ad-spend-shape";
import { readSatoslimMetaHealthView } from "@/lib/satoslim-orders/meta/health";
import { statusLabel } from "@/lib/satoslim-orders/normalize";
import { shopNowView } from "@/lib/satoslim-orders/shop-now-shape";
import { readSatoslimSummary } from "@/lib/satoslim-orders/summary";
import { isSyncQuietNote } from "@/lib/satoslim-orders/sync-plan";
import {
  cairoToday,
  formatCount,
  formatEgp,
  liveOrdersNote,
  SATOSLIM_RANGE_LABELS,
  SATOSLIM_RANGES,
  SATOSLIM_STORE_FLOOR,
  satoslimPeriodOf,
  type SatoslimPeriod,
} from "@/lib/satoslim-orders/summary-shape";
import { readSatoslimTikTokViews, readTikTokCostsOrNull } from "@/lib/satoslim-orders/tiktok/spend";
import type { AdPlacesView } from "@/lib/satoslim-orders/tiktok/spend-shape";
import { visitorCampaignsView } from "@/lib/satoslim-orders/visitor-campaigns-shape";
import { readSatoslimShopNow, readSatoslimVisitorSteps } from "@/lib/satoslim-orders/visitor-steps";
import { finishedWindow, visitorStepsView, visitorWindow } from "@/lib/satoslim-orders/visitor-steps-shape";

/**
 * Satoslim online sales dashboard (owner, 6 Dec 2026): the orders placed on the agency's Easy Orders store, copied every
 * minute, with the returns from the agency's daily sheet.
 *
 * 🔴 CONFIDENTIAL PRODUCT: the CEO, the Super Admin, the Finance Manager and the Marketing Manager only
 * (src/lib/satoslim-orders/access.ts). Nothing here widens Satoslim anywhere else in Phoenix.
 * The buyer's name and phone are never shown on this page; the orders export (7 Dec 2026) carries them, for the same seats.
 */

const CAIRO_DATE = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", day: "numeric", month: "short", year: "numeric" });
const CAIRO_DATE_TIME = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Cairo",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

function dayLabel(day: string): string {
  return CAIRO_DATE.format(new Date(`${day}T12:00:00Z`));
}

function monthLabel(month: string): string {
  return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T12:00:00Z`));
}

export function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? (value[0] ?? "") : (value ?? "")).trim();
}

/**
 * The period a dashboard address asks for: ?from=&to= (the days the viewer chose, owner 10 Dec 2026) or ?range=
 * ("This month" when it names none). The rules are satoslimPeriodOf's, in summary-shape.ts.
 */
export function satoslimPeriodFromParams(params: Record<string, string | string[] | undefined>, today: string = cairoToday()): SatoslimPeriod {
  return satoslimPeriodOf({ range: firstParam(params.range), from: firstParam(params.from), to: firstParam(params.to) }, today);
}

type Column = { label: string; width: string; align?: "right" };

/** A cell's first line, and anything after a line break under it, smaller. Each line takes its own direction. */
function CellLines({ text }: { text: string }) {
  const [first, ...rest] = text.split("\n");
  if (rest.length === 0) return first;
  return (
    <>
      <span className="block" dir="auto">
        {first}
      </span>
      {rest.map((line) => (
        <span key={line} className="block text-xs font-normal text-slate-500" dir="auto">
          {line}
        </span>
      ))}
    </>
  );
}

/** A table on desktop, stacked cards on a phone — never a sideways scroll. `wide`: many columns, so a tablet gets the cards too. */
function FitTable({ columns, rows, empty, wide = false }: { columns: Column[]; rows: Array<Array<string>>; empty: string; wide?: boolean }) {
  if (rows.length === 0) return <p className="p-4 text-sm text-slate-600">{empty}</p>;
  return (
    <>
      <table className={`hidden w-full table-fixed text-sm ${wide ? "xl:table" : "md:table"}`}>
        <colgroup>
          {columns.map((column) => (
            <col key={column.label} style={{ width: column.width }} />
          ))}
        </colgroup>
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
            {columns.map((column) => (
              <th key={column.label} className={`px-3 py-2 font-semibold ${column.align === "right" ? "text-right" : ""}`}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} className={index % 2 ? "bg-slate-50/60" : ""}>
              {row.map((cell, cellIndex) => (
                <td
                  key={cellIndex}
                  className={`break-words px-3 py-2 text-slate-800 ${columns[cellIndex]?.align === "right" ? "text-right tabular-nums" : ""}`}
                  dir="auto"
                >
                  <CellLines text={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className={`divide-y divide-slate-200 ${wide ? "xl:hidden" : "md:hidden"}`}>
        {rows.map((row, index) => (
          <li key={index} className="space-y-1 px-4 py-3">
            <p className="break-words font-semibold text-slate-900" dir="auto">
              <CellLines text={row[0]} />
            </p>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
              {row.slice(1).map((cell, cellIndex) => (
                <div key={cellIndex} className="min-w-0">
                  <dt className="text-xs text-slate-500">{columns[cellIndex + 1]?.label}</dt>
                  <dd className="break-words tabular-nums text-slate-800">
                    <CellLines text={cell} />
                  </dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}

const VISITOR_CARDS = [
  { icon: Users, tone: "blue" },
  { icon: Eye, tone: "violet" },
  { icon: ClipboardList, tone: "orange" },
  { icon: BadgeCheck, tone: "emerald" },
] as const;

const visitorColumns = (first: string): Column[] => [
  { label: first, width: "25%" },
  { label: "Visitors", width: "14%", align: "right" },
  { label: "Saw the product", width: "15%", align: "right" },
  { label: "Started the form", width: "15%", align: "right" },
  { label: "Placed the order", width: "15%", align: "right" },
  { label: "Orders per 100 visitors", width: "16%", align: "right" },
];

const campaignColumns: Column[] = [
  { label: "Campaign", width: "28%" },
  { label: "Visitors", width: "11%", align: "right" },
  { label: "Saw the product", width: "12%", align: "right" },
  { label: "Started the form", width: "12%", align: "right" },
  { label: "Placed the order", width: "12%", align: "right" },
  { label: "Orders per 100 visitors", width: "12%", align: "right" },
  { label: "Cost per visitor", width: "13%", align: "right" },
];

/** "In the shop right now" (owner, 23 Dec 2026): the last 30 minutes, for every seat, whenever the period holds today. */
async function SatoslimShopNow() {
  const view = shopNowView(await readSatoslimShopNow());
  return (
    <AdminTableShell title="In the shop right now" description="The last 30 minutes, counted by Google Analytics on the shop itself. Open the page again for a newer count.">
      {view.notice ? (
        <div className="p-4">
          <AdminCallout tone="warning">
            <span>{view.notice}</span>
          </AdminCallout>
        </div>
      ) : (
        <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
          {view.cards.map((card, index) => {
            const { icon: Icon, tone } = VISITOR_CARDS[index % VISITOR_CARDS.length];
            return <AdminStatCard key={card.label} icon={<Icon className="h-5 w-5" />} label={card.label} value={card.value} description={card.description} tone={tone} size="compact" />;
          })}
        </div>
      )}
    </AdminTableShell>
  );
}

const VISITOR_TITLE = "Where the shop's visitors leave";
const VISITOR_DESCRIPTION =
  "Counted by Google Analytics on the shop itself, whatever brought the visitor. A visitor whose browser blocks counting is missed, so the store's own orders stay the true count.";

/**
 * "Where the shop's visitors leave" (owner, 23 Dec 2026): the four steps to an order, for the period chosen above. Asked
 * of Google when the page opens, so it is drawn after the rest and never holds the page; every word and figure is built
 * in src/lib/satoslim-orders/visitor-steps-shape.ts, and nothing unread is a zero.
 */
async function SatoslimVisitorSteps({ from, to, orderDays, seesSpend }: { from: string; to: string; orderDays: Array<{ day: string; orders: number }> | null; seesSpend: boolean }) {
  const window = visitorWindow(from, to);
  const finished = window ? finishedWindow(window, cairoToday()) : null;
  // The spend is asked for only when this seat may see it.
  const priced = seesSpend ? finished : null;
  const [read, costs, tiktok] = await Promise.all([
    readSatoslimVisitorSteps(from, to),
    priced ? readAdCostsOrNull(priced.from, priced.to) : null,
    priced ? readTikTokCostsOrNull(priced.from, priced.to) : null,
  ]);
  const view = visitorStepsView({ read, from, to, orderDays, now: new Date() });
  const campaigns = seesSpend && read?.state === "read" && view.cards.length > 0 ? visitorCampaignsView({ campaigns: read.steps.campaigns, finished, costs, tiktok }) : null;

  return (
    <section aria-label={VISITOR_TITLE} className="space-y-5">
      <AdminTableShell title={VISITOR_TITLE} description={VISITOR_DESCRIPTION}>
        {view.notices.length > 0 ? (
          <div className="space-y-3 p-4">
            {view.notices.map((notice) => (
              <AdminCallout key={notice.text} tone={notice.tone}>
                <span>{notice.text}</span>
              </AdminCallout>
            ))}
          </div>
        ) : null}
        {view.cards.length > 0 ? (
          <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
            {view.cards.map((card, index) => {
              const { icon: Icon, tone } = VISITOR_CARDS[index % VISITOR_CARDS.length];
              return <AdminStatCard key={card.label} icon={<Icon className="h-5 w-5" />} label={card.label} value={card.value} description={card.description} tone={tone} size="compact" />;
            })}
          </div>
        ) : null}
        {view.verdict ? <p className="break-words px-4 pb-4 text-sm font-semibold text-slate-900">{view.verdict}</p> : null}
      </AdminTableShell>

      {view.cards.length > 0 ? (
        <>
          <AdminTableShell title="Visitors by source" description="What brought each visitor to the shop. Someone who came from two places is counted in both.">
            <FitTable columns={visitorColumns("Source")} rows={view.sources} empty="Google has not named the sources of these days yet." />
          </AdminTableShell>
          {campaigns ? (
            <AdminTableShell
              title="Visitors by campaign"
              description="Which ad brings buyers and which brings people who leave. The cost is what Meta or TikTok took divided by the visitors its link brought. Only the Super Admin sees this table."
            >
              <div className="space-y-1 p-4 text-sm text-slate-600">
                {campaigns.notices.map((notice) => (
                  <p key={notice} className="break-words">
                    {notice}
                  </p>
                ))}
                {campaigns.verdict ? <p className="break-words font-semibold text-slate-900">{campaigns.verdict}</p> : null}
              </div>
              {campaigns.rows.length > 0 ? <FitTable wide columns={campaignColumns} rows={campaigns.rows} empty="" /> : null}
            </AdminTableShell>
          ) : null}
          <AdminTableShell
            title={view.spans.by === "month" ? "Visitors by month" : "Visitors by day"}
            description={`Newest first, in Cairo days. Someone who came ${view.spans.by === "month" ? "in two months is counted in both" : "on two days is counted on both"}, so these add up to more than the total above.`}
          >
            <FitTable columns={visitorColumns(view.spans.by === "month" ? "Month" : "Day")} rows={view.spans.rows} empty="Google has no figures for these days yet." />
          </AdminTableShell>
        </>
      ) : null}
    </section>
  );
}

const AD_COST_CARDS = [
  { icon: Banknote, tone: "blue" },
  { icon: TrendingUp, tone: "emerald" },
  { icon: ShoppingBag, tone: "violet" },
  { icon: ReceiptText, tone: "orange" },
  { icon: BadgeCheck, tone: "emerald" },
  { icon: TriangleAlert, tone: "rose" },
] as const;

const adCostColumns = (first: string): Column[] => [
  { label: first, width: "27%" },
  { label: "Spent", width: "11%", align: "right" },
  { label: "Orders", width: "8%", align: "right" },
  { label: "Meta's count", width: "9%", align: "right" },
  { label: "Confirmed", width: "11%", align: "right" },
  { label: "Cost per order", width: "11%", align: "right" },
  { label: "Cost per confirmed", width: "12%", align: "right" },
  { label: "Sales per EGP", width: "11%", align: "right" },
];

/** The same without Meta's own count, which TikTok's tables have none of. */
const tiktokCostColumns = (first: string): Column[] => [
  { label: first, width: "30%" },
  { label: "Spent", width: "12%", align: "right" },
  { label: "Orders", width: "9%", align: "right" },
  { label: "Confirmed", width: "13%", align: "right" },
  { label: "Cost per order", width: "12%", align: "right" },
  { label: "Cost per confirmed", width: "12%", align: "right" },
  { label: "Sales per EGP", width: "12%", align: "right" },
];

/** What one platform's ads cost: the notices, six cards, the campaigns, then the days. Every word and figure is the view's. */
function AdCostSection({
  title,
  description,
  daysDescription,
  empty,
  readNote,
  view,
  columns,
  exportHref,
  children,
}: {
  title: string;
  description: string;
  daysDescription: string;
  empty: string;
  readNote: string | null;
  view: AdSpendView;
  columns: (first: string) => Column[];
  exportHref?: string;
  children?: ReactNode;
}) {
  const shown = view.cards.length > 0;
  return (
    <section aria-label={title} className="space-y-5">
      <AdminTableShell title={title} description={description}>
        {readNote || (exportHref && shown) ? (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4">
            <p className="text-sm text-slate-600">{readNote}</p>
            {exportHref && shown ? (
              <a href={exportHref} download className={phxButtonGhostClassName}>
                <Download className="h-4 w-4" aria-hidden="true" />
                Export what the ads cost (Excel)
              </a>
            ) : null}
          </div>
        ) : null}
        {view.notices.length > 0 ? (
          <div className="space-y-3 p-4">
            {view.notices.map((notice) => (
              <AdminCallout key={notice.text} tone={notice.tone}>
                <span>{notice.text}</span>
              </AdminCallout>
            ))}
          </div>
        ) : null}
        {shown ? (
          <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
            {view.cards.map((card, index) => {
              const { icon: Icon, tone } = AD_COST_CARDS[index % AD_COST_CARDS.length];
              return <AdminStatCard key={card.label} icon={<Icon className="h-5 w-5" />} label={card.label} value={card.value} description={card.description} tone={tone} size="compact" />;
            })}
          </div>
        ) : null}
        {view.verdicts.length > 0 ? (
          <ul className="space-y-1 px-4 pb-4 text-sm text-slate-800">
            {view.verdicts.map((verdict) => (
              <li key={verdict} className="break-words">
                {verdict}
              </li>
            ))}
          </ul>
        ) : null}
        {shown ? <FitTable wide columns={columns("Campaign")} rows={view.rows} empty={empty} /> : null}
        {children}
      </AdminTableShell>

      {view.daily.rows.length > 1 ? (
        <AdminTableShell title={`${title}, by ${view.daily.by === "month" ? "month" : "day"}`} description={daysDescription}>
          <FitTable wide columns={columns(view.daily.by === "month" ? "Month" : "Day")} rows={view.daily.rows} empty={empty} />
        </AdminTableShell>
      ) : null}
    </section>
  );
}

/**
 * "What the Meta ads cost" (owner, 22 Dec 2026): each campaign's spend beside the live orders it brought, for the period
 * chosen above. Read from the days the hourly job saved; every word and figure is built in
 * src/lib/satoslim-orders/meta/ad-spend-shape.ts (adSpendView), and nothing unread is a zero.
 */
async function SatoslimAdCosts({ from, to }: { from: string; to: string }) {
  const view = await readSatoslimAdSpendView(from, to);
  return (
    <AdCostSection
      title="What the Meta ads cost"
      description="Facebook and Instagram spend as Meta reports it, before any tax, read every hour, beside the live orders each campaign brought. Confirmed means the buyer confirmed the order, not that it was delivered and paid; the newest buyers may not have answered yet."
      daysDescription="Newest first, in Cairo days: the spend, and every order Facebook and Instagram brought, with a campaign number or without."
      empty="Meta reports no spend in this period."
      readNote={view.readAt ? `Last read from Meta on ${view.readAt} (Cairo).` : null}
      view={view}
      columns={adCostColumns}
      exportHref={`/api/admin/satoslim/ad-costs/export?from=${from}&to=${to}`}
    />
  );
}

/**
 * "What the TikTok ads cost" and "Meta and TikTok, side by side" (owner, 23 Dec 2026: "Build TikTok ad cost"). Read from the
 * saved days; every word and figure is built in src/lib/satoslim-orders/tiktok/spend-shape.ts, and nothing unread is a zero.
 * Until Phoenix can read the TikTok ad account itself, the spend comes from a report file loaded here.
 */
async function SatoslimTikTokAdCosts({ from, to }: { from: string; to: string }) {
  const { connected, places, spend } = await readSatoslimTikTokViews(from, to);
  return (
    <>
      <AdCostSection
        title="What the TikTok ads cost"
        description={`TikTok spend before any tax, ${connected ? "read every hour" : "from a report file until Phoenix can read the TikTok ad account itself"}, beside the live orders each campaign brought. A TikTok ad's link carries its campaign's name, so an order is tied to its campaign by the name. Confirmed means the buyer confirmed the order, not that it was delivered and paid.`}
        daysDescription="Newest first: the spend, and every order TikTok brought, with a campaign name or without."
        empty="TikTok reports no spend in this period."
        readNote={connected && spend.readAt ? `Last read from TikTok on ${spend.readAt} (Cairo).` : null}
        view={spend}
        columns={tiktokCostColumns}
      >
        {connected ? null : <SatoslimTikTokSpendUpload />}
      </AdCostSection>
      {places ? <SatoslimAdPlaces view={places} /> : null}
    </>
  );
}

function SatoslimAdPlaces({ view }: { view: AdPlacesView }) {
  return (
    <section aria-label="Meta and TikTok, side by side">
      <AdminTableShell
        title="Meta and TikTok, side by side"
        description="The same days for both, never added together. The sentences set the two against each other week by week over every day both are held, not only the days chosen above, so a dear week counts against both alike."
      >
        <div className="space-y-1 p-4 text-sm text-slate-600">
          {view.notices.map((notice) => (
            <p key={notice} className="break-words">
              {notice}
            </p>
          ))}
          {view.verdicts.map((verdict) => (
            <p key={verdict} className="break-words font-semibold text-slate-900">
              {verdict}
            </p>
          ))}
        </div>
        {view.rows.length > 0 ? <FitTable wide columns={tiktokCostColumns("Where")} rows={view.rows} empty="" /> : null}
      </AdminTableShell>
    </section>
  );
}

const adCompareColumns = (first: string): Column[] => [
  { label: first, width: "22%" },
  { label: "Spent", width: "17%", align: "right" },
  { label: "Orders", width: "9%", align: "right" },
  { label: "Same money on the rest", width: "14%", align: "right" },
  { label: "Since the start", width: "17%" },
  { label: "Last 4 weeks", width: "21%" },
];

/**
 * "The same money, the same weeks" (owner, 23 Dec 2026): is a place, an age or a campaign really dearer, or was it only
 * spending when every ad was dear? It covers the ads' whole life, never the period chosen above: one week or month judged
 * alone misled him and his ads team. Every word and figure is built in src/lib/satoslim-orders/meta/ad-compare-shape.ts.
 */
async function SatoslimAdCompare() {
  const view = await readSatoslimAdCompareView();

  return (
    <section aria-label="Which ads are really dearer">
      <AdminTableShell
        title="Which ads are really dearer"
        description="Each part of the ads beside the orders the same money brought on the rest of them in the same weeks, so a dear month counts against every ad alike. It covers all their time, not the period chosen above. Orders here are Meta's own count after a click on an ad, because the store cannot tell the place or the age."
      >
        {view.notices.length > 0 ? (
          <div className="space-y-3 p-4">
            {view.notices.map((notice) => (
              <AdminCallout key={notice.text} tone={notice.tone}>
                <span>{notice.text}</span>
              </AdminCallout>
            ))}
          </div>
        ) : null}
        {view.tables.map((table) => (
          <div key={table.key} className="border-t border-slate-200 first:border-t-0">
            <div className="space-y-1 px-4 pb-3 pt-4">
              <h3 className="text-sm font-semibold text-slate-900">{table.title}</h3>
              <p className="break-words text-sm text-slate-600">{table.description}</p>
              <ul className="space-y-1 pt-1 text-sm text-slate-800">
                {table.verdicts.map((verdict) => (
                  <li key={verdict} className="break-words" dir="auto">
                    {verdict}
                  </li>
                ))}
              </ul>
            </div>
            <FitTable wide columns={adCompareColumns(table.first)} rows={table.rows} empty="Nothing to compare yet." />
          </div>
        ))}
      </AdminTableShell>
    </section>
  );
}

/**
 * "Meta account health" (owner, 7 Dec 2026): what Meta says about Satoslim's three ad accounts, the ads it rejected
 * and why, and the page's and the Instagram account's followers, as the hourly check last read them. Read only:
 * nothing here changes anything on Meta. What it says is built in src/lib/satoslim-orders/meta/health-shape.ts
 * (metaHealthView): a reading Meta did not answer keeps its last value with its time, and nothing unread is a zero.
 */
async function SatoslimMetaHealth({ role }: { role: PhoenixRole }) {
  const view = await readSatoslimMetaHealthView(role === "Super Admin");

  return (
    <section aria-label="Meta account health" className="space-y-5">
      <AdminTableShell
        title="Meta account health"
        description="What Meta says about Satoslim's ad accounts, read every hour. Phoenix only reads: budgets and switching ads on or off stay in Ads Manager."
      >
        {view.notices.length > 0 ? (
          <div className="space-y-3 p-4">
            {view.notices.map((notice) => (
              <AdminCallout key={notice.text} tone={notice.tone}>
                <span>{notice.text}</span>
              </AdminCallout>
            ))}
          </div>
        ) : null}
        {view.empty ? null : (
          <FitTable
            columns={[
              { label: "Ad account", width: "18%" },
              { label: "What it is for", width: "30%" },
              { label: "Status on Meta", width: "34%" },
              { label: "Rejected ads", width: "18%" },
            ]}
            rows={view.accounts}
            empty="No ad account has been read yet."
          />
        )}
      </AdminTableShell>

      {view.empty ? null : (
        <div className="grid gap-5 xl:grid-cols-2">
          <AdminTableShell title="Ads Meta rejected" description="Each ad Meta holds as rejected in the three accounts, with the reason Meta gave.">
            <FitTable
              columns={[
                { label: "Ad", width: "28%" },
                { label: "Campaign and ad account", width: "30%" },
                { label: "Meta's reason", width: "42%" },
              ]}
              rows={view.rejectedAds}
              empty={view.rejectedAdsEmpty}
            />
          </AdminTableShell>

          <AdminTableShell title="Facebook and Instagram followers" description="How many people follow the Satoslim page and its Instagram account.">
            <FitTable
              columns={[
                { label: "Where", width: "44%" },
                { label: "Followers", width: "22%", align: "right" },
                { label: "Read", width: "34%" },
              ]}
              rows={view.followers}
              empty="The followers have not been read yet."
            />
          </AdminTableShell>
        </div>
      )}
    </section>
  );
}

/**
 * The whole dashboard, shared by /admin/satoslim (CEO, Finance Manager, Super Admin — admin shell) and
 * /employee-portals/satoslim (Marketing Manager — portal shell). The CALLER checks canViewSatoslimDashboard first.
 */
export async function SatoslimDashboard({
  role,
  hrId = null,
  period,
  basePath,
  showHero = true,
}: {
  role: PhoenixRole;
  hrId?: string | null;
  period: SatoslimPeriod;
  basePath: string;
  showHero?: boolean;
}) {
  const today = cairoToday();
  const { range, from, to } = period;
  const read = await readSatoslimSummary(from, to);
  const sync = read.sync;

  const historyComplete = sync?.backfillFloor !== null && sync?.backfillFloor !== undefined && sync.backfillFloor <= 1;

  return (
    <div className="space-y-5">
      {showHero ? <AdminPageHero
        eyebrow="Sales"
        title="Satoslim online sales"
        description="Orders placed on the agency's Easy Orders store, copied into Phoenix every two minutes, with the returns from the agency's daily sheet. Value is the products' value, without the shipping the buyer pays. Satoslim is confidential: this page is open to the CEO, the Finance Manager, the Marketing Manager, the Admin Assistant and the Super Admin only."
        icon={<ShoppingBag className="h-3.5 w-3.5" />}
        actions={
          canManageSatoslimWhatsApp(role) ? (
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <Link href="/admin/satoslim/whatsapp" className="text-sm font-semibold text-blue-700 underline underline-offset-2">
                WhatsApp confirmations
              </Link>
              <Link href="/admin/satoslim/comments" className="text-sm font-semibold text-blue-700 underline underline-offset-2">
                Facebook and Instagram comments
              </Link>
            </div>
          ) : null
        }
      /> : null}

      <nav aria-label="Period" className="flex flex-wrap gap-2">
        {SATOSLIM_RANGES.map((value) => (
          <Link
            key={value}
            href={value === "month" ? basePath : `${basePath}?range=${value}`}
            className={`border px-3 py-1.5 text-sm font-semibold ${
              value === range ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-slate-400"
            }`}
            aria-current={value === range ? "page" : undefined}
          >
            {SATOSLIM_RANGE_LABELS[value]}
          </Link>
        ))}
      </nav>
      {/* Any period the viewer wants (owner, 10 Dec 2026: "from 8 December to 9 December, and the export"): a plain GET
          form, so the figures below, the orders export and the returns export all follow the chosen days. */}
      <form
        key={`${from}-${to}`}
        method="get"
        action={basePath}
        aria-label="Choose your own period"
        className="grid min-w-0 grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap"
      >
        <label className="min-w-0 sm:w-44">
          <span className={phxLabelClassName}>From</span>
          <input name="from" type="date" required defaultValue={from} min={SATOSLIM_STORE_FLOOR} max={today} className={phxFieldClassName} />
        </label>
        <label className="min-w-0 sm:w-44">
          <span className={phxLabelClassName}>To</span>
          <input name="to" type="date" required defaultValue={to} min={SATOSLIM_STORE_FLOOR} max={today} className={phxFieldClassName} />
        </label>
        <div className="col-span-2 min-w-0 sm:col-span-1">
          <button type="submit" className={phxButtonPrimaryClassName}>
            Show these days
          </button>
        </div>
      </form>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          {range === "custom" ? "Your chosen days" : SATOSLIM_RANGE_LABELS[range]}: {dayLabel(from === SATOSLIM_STORE_FLOOR ? "2025-08-01" : from)} to{" "}
          {dayLabel(to)} (Cairo days).
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {canViewSatoslimChats(role, hrId) ? (
            <Link href={`${basePath}/chats`} className={phxButtonGhostClassName}>
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              WhatsApp chats
            </Link>
          ) : null}
          {/* The Super Admin has the whole comments page in the head of this one. */}
          {canAnswerSatoslimComments(role, hrId) && !canManageSatoslimWhatsApp(role) ? (
            <Link href={`${basePath}/comments`} className={phxButtonGhostClassName}>
              <MessageSquareReply className="h-4 w-4" aria-hidden="true" />
              Comments to answer
            </Link>
          ) : null}
          <a href={`/api/admin/satoslim/orders/export?from=${from}&to=${to}`} download className={phxButtonGhostClassName}>
            <Download className="h-4 w-4" aria-hidden="true" />
            Export this period&rsquo;s orders (Excel)
          </a>
        </div>
      </div>

      {sync === null ? (
        <AdminCallout tone="danger">
          <span>Phoenix could not read how far the Easy Orders copy has got, so these figures may be incomplete.</span>
        </AdminCallout>
      ) : !historyComplete ? (
        <AdminCallout tone="warning">
          <span>
            The order history is still loading from Easy Orders (it can only be read one order at a time, 30 every two minutes).
            {sync.ordersHeld !== null ? ` ${formatCount(sync.ordersHeld)} orders are in Phoenix so far` : ""}
            {sync.oldestHeldAt ? `, back to ${CAIRO_DATE.format(new Date(sync.oldestHeldAt))}` : ""}
            {sync.newestNumber ? `, of about ${formatCount(sync.newestNumber)} in the store` : ""}. Figures for older days are not complete
            until this note disappears.
          </span>
        </AdminCallout>
      ) : null}
      {sync?.lastError ? (
        <AdminCallout tone={isSyncQuietNote(sync.lastError) ? "warning" : "danger"}>
          <span>
            {isSyncQuietNote(sync.lastError) ? "The copy from Easy Orders is running, with a note" : "The last copy from Easy Orders failed"}
            {sync.lastRunAt ? ` (${CAIRO_DATE_TIME.format(new Date(sync.lastRunAt))})` : ""}: {sync.lastError}
          </span>
        </AdminCallout>
      ) : null}

      {!read.ok ? (
        <AdminCallout tone="danger">
          <span>{read.message} Nothing below is a zero — it is unread.</span>
        </AdminCallout>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <AdminStatCard icon={<ReceiptText className="h-5 w-5" />} label="Orders" value={formatCount(read.summary.totals.orders)} description={liveOrdersNote(read.summary.totals)} tone="blue" size="compact" />
            <AdminStatCard icon={<Boxes className="h-5 w-5" />} label="Units" value={formatCount(read.summary.totals.units)} description="Satoslim boxes ordered" tone="violet" size="compact" />
            <AdminStatCard icon={<PackageCheck className="h-5 w-5" />} label="Sales value" value={formatEgp(read.summary.totals.value)} description="Products, without shipping" tone="emerald" size="compact" />
            <AdminStatCard
              icon={<ShoppingBag className="h-5 w-5" />}
              label="Average order"
              value={read.summary.totals.orders ? formatEgp(read.summary.totals.value / read.summary.totals.orders) : "No orders"}
              description={read.summary.totals.orders ? `${(read.summary.totals.units / read.summary.totals.orders).toFixed(1)} boxes per order` : "In this period"}
              tone="orange"
              size="compact"
            />
            <AdminStatCard
              icon={<RotateCcw className="h-5 w-5" />}
              label="Returns"
              value={read.summary.returns.orders ? formatCount(read.summary.returns.orders) : "None recorded"}
              description={read.summary.returns.orders ? `${formatCount(read.summary.returns.units)} boxes, from the agency's sheet` : "Or the agency's returns sheet for these days is not loaded yet"}
              tone="rose"
              size="compact"
            />
            <AdminStatCard
              icon={<TriangleAlert className="h-5 w-5" />}
              label="Flagged low quality"
              value={formatCount(read.summary.totals.low_quality)}
              description="Easy Orders' own doubtful-order flag"
              tone="orange"
              size="compact"
            />
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <AdminTableShell title="By day" description="Newest first. Returns are counted on the day the agency's sheet says the order came back; a day with none on a loaded sheet reads None.">
              <FitTable
                columns={[
                  { label: "Day", width: "34%" },
                  { label: "Orders", width: "16%", align: "right" },
                  { label: "Units", width: "16%", align: "right" },
                  { label: "Value", width: "20%", align: "right" },
                  { label: "Returns", width: "14%", align: "right" },
                ]}
                rows={[...new Set([...read.summary.days.map((d) => d.day), ...read.summary.returnDays.map((d) => d.day)])]
                  .sort()
                  .reverse()
                  .slice(0, 62)
                  .map((day) => {
                    const d = read.summary.days.find((row) => row.day === day);
                    const r = read.summary.returnDays.find((row) => row.day === day);
                    return [dayLabel(day), formatCount(d?.orders ?? 0), formatCount(d?.units ?? 0), formatEgp(d?.value ?? 0), r?.orders ? formatCount(r.orders) : "None"];
                  })}
                empty="No orders in this period."
              />
            </AdminTableShell>

            <AdminTableShell title="By governorate" description="Where the buyers asked for delivery.">
              <FitTable
                columns={[
                  { label: "Governorate", width: "40%" },
                  { label: "Orders", width: "18%", align: "right" },
                  { label: "Units", width: "18%", align: "right" },
                  { label: "Value", width: "24%", align: "right" },
                ]}
                rows={read.summary.governorates.map((g) => [g.governorate, formatCount(g.orders), formatCount(g.units), formatEgp(g.value)])}
                empty="No orders in this period."
              />
            </AdminTableShell>

            <AdminTableShell title="By source" description="The ad or page that brought the buyer (Easy Orders' tracking).">
              <FitTable
                columns={[
                  { label: "Source", width: "40%" },
                  { label: "Orders", width: "18%", align: "right" },
                  { label: "Units", width: "18%", align: "right" },
                  { label: "Value", width: "24%", align: "right" },
                ]}
                rows={read.summary.sources.map((s) => [s.source, formatCount(s.orders), formatCount(s.units), formatEgp(s.value)])}
                empty="No orders in this period."
              />
            </AdminTableShell>

            <AdminTableShell title="Boxes per order" description="How many boxes buyers take at once — the bundle offers.">
              <FitTable
                columns={[
                  { label: "Boxes in the order", width: "60%" },
                  { label: "Orders", width: "40%", align: "right" },
                ]}
                rows={read.summary.bundles.map((b) => [b.units === 1 ? "1 box" : `${b.units} boxes`, formatCount(b.orders)])}
                empty="No orders in this period."
              />
            </AdminTableShell>

            <AdminTableShell title="By month" description="Calendar months in Cairo time.">
              <FitTable
                columns={[
                  { label: "Month", width: "34%" },
                  { label: "Orders", width: "20%", align: "right" },
                  { label: "Units", width: "20%", align: "right" },
                  { label: "Value", width: "26%", align: "right" },
                ]}
                rows={[...read.summary.months].reverse().map((m) => [monthLabel(m.month), formatCount(m.orders), formatCount(m.units), formatEgp(m.value)])}
                empty="No orders in this period."
              />
            </AdminTableShell>

            <AdminTableShell
              title="Status in Easy Orders"
              description="As the store holds it. The agency confirms and ships outside Easy Orders, so most orders stay Pending there — this is not a delivered or returned count."
            >
              <FitTable
                columns={[
                  { label: "Status", width: "50%" },
                  { label: "Orders", width: "25%", align: "right" },
                  { label: "Units", width: "25%", align: "right" },
                ]}
                rows={read.summary.statuses.map((s) => [statusLabel(s.status), formatCount(s.orders), formatCount(s.units)])}
                empty="No orders in this period."
              />
            </AdminTableShell>
          </div>

          {read.summary.returns.unmatched > 0 ? (
            <AdminCallout tone="warning">
              <span>
                {formatCount(read.summary.returns.unmatched)} returns in this period name an order number Phoenix does not hold yet, so their boxes
                and value are not counted. They match once the order history finishes loading.
              </span>
            </AdminCallout>
          ) : null}
        </>
      )}

      {/* Every seat of this page sees the visitors. Google is asked after the page is drawn, so it never holds the figures above. */}
      {to >= today ? (
        <Suspense
          fallback={
            <AdminTableShell title="In the shop right now" description="The last 30 minutes, counted by Google Analytics on the shop itself.">
              <p className="p-4 text-sm text-slate-600">Reading the live count from Google.</p>
            </AdminTableShell>
          }
        >
          <SatoslimShopNow />
        </Suspense>
      ) : null}
      <Suspense
        key={`visitors-${from}-${to}`}
        fallback={
          <AdminTableShell title={VISITOR_TITLE} description={VISITOR_DESCRIPTION}>
            <p className="p-4 text-sm text-slate-600">Reading the visitors from Google.</p>
          </AdminTableShell>
        }
      >
        {/* The campaign table inside carries the ad spend, so it is the Super Admin's alone. */}
        <SatoslimVisitorSteps from={from} to={to} orderDays={read.ok ? read.summary.days : null} seesSpend={canSeeSatoslimAdSpend(role)} />
      </Suspense>

      {/* What the ads cost is the Super Admin's alone too: not drawn, and not read, for any other seat. */}
      {canSeeSatoslimAdSpend(role) ? <SatoslimAdCosts from={from} to={to} /> : null}
      {canSeeSatoslimAdSpend(role) ? <SatoslimTikTokAdCosts from={from} to={to} /> : null}
      {canSeeSatoslimAdSpend(role) ? <SatoslimAdCompare /> : null}

      {/* Meta account health is the Super Admin's alone (owner, 8 Dec 2026): not drawn, and not read, for any other seat. */}
      {canSeeSatoslimMetaHealth(role) ? <SatoslimMetaHealth role={role} /> : null}

      {/* The 11:00 returns reminder's button lands here (src/lib/satoslim-orders/returns-reminder.ts). */}
      <div id="returns-sheet" className="scroll-mt-24">
        <AdminTableShell title="Load the agency's returns sheet" description="The daily returns sheet (المرتجعات): one row per returned order, with its order number. Start from the blank template; loading the same sheet twice changes nothing. The export holds the returns of the period chosen above.">
          <SatoslimReturnsUpload today={today} from={from} to={to} />
        </AdminTableShell>
      </div>
    </div>
  );
}
