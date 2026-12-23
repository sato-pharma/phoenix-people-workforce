import { COMMENT_CAMPAIGN } from "./comments/rules";
import { adCampaignLabel, SATOSLIM_MESSAGES_TAG, type AdCosts } from "./meta/ad-spend-shape";
import { formatCount } from "./summary-shape";
import { spanLabel, stepCells, type StepCounts, type VisitorCampaign } from "./visitor-steps-shape";

/**
 * WHICH CAMPAIGN BRINGS VISITORS WHO LEAVE (owner, 23 Dec 2026: "is this the best you can do?") — Google's visitors
 * beside Meta's spend, for the days Google has FINISHED only. Pure: no key, no network, no database.
 *
 * 🔒 IT CARRIES THE AD SPEND, so it is the Super Admin's alone (canSeeSatoslimAdSpend), like "What the Meta ads cost".
 *
 * 🔴 The two meet on Meta's campaign NUMBER, never on a name. A TikTok campaign has no spend in Phoenix: "Not known".
 */

/** A campaign is named only when, at the usual rate, its visitors should have brought this many orders. */
const EXPECTED_ORDERS_TO_NAME = 5;

function tagLabel(tag: string | null, costs: AdCosts | null): string {
  if (tag === null) return "No campaign on the link";
  const campaign = costs?.campaigns.find((candidate) => candidate.id === tag);
  if (campaign && costs) return adCampaignLabel(campaign, costs.campaigns);
  if (tag === SATOSLIM_MESSAGES_TAG) return "The link sent in messages";
  if (tag === COMMENT_CAMPAIGN) return "Phoenix's private replies to comments";
  return /^\d{10,}$/.test(tag) ? `Meta campaign number ${tag}` : tag;
}

const per100 = (counts: StepCounts) => ((counts[3] / counts[0]) * 100).toFixed(1);

export type VisitorCampaignsView = { notices: string[]; verdict: string | null; rows: string[][] };

export function visitorCampaignsView(input: {
  /** Null = no finished day in the period yet. */
  campaigns: readonly VisitorCampaign[] | null;
  finished: { from: string; to: string } | null;
  /** The spend of exactly the finished days; null when Phoenix's own database could not be read. */
  costs: AdCosts | null;
}): VisitorCampaignsView {
  const { campaigns, finished, costs } = input;
  if (!campaigns || !finished) return { notices: ["Google finishes a day within two days, and none of these days is finished yet."], verdict: null, rows: [] };

  const notices = [`${finished.from === finished.to ? `For ${spanLabel(finished.to)}` : `From ${spanLabel(finished.from)} to ${spanLabel(finished.to)}`}, the days Google has finished counting.`];
  // Spend of other days than the visitors' would make a wrong price, so it is not used at all.
  const spendCovers = costs !== null && costs.from === finished.from && costs.to === finished.to;
  if (!spendCovers) notices.push("Phoenix does not hold Meta's spend for all of these days, so no cost per visitor is shown.");

  // A campaign that spent and brought no visitor Google knows is a line of its own, never left out.
  const seen = new Set(campaigns.map((row) => row.tag));
  const silent = spendCovers ? costs.campaigns.filter((campaign) => campaign.spend > 0 && !seen.has(campaign.id)).map((campaign) => ({ tag: campaign.id, counts: [0, 0, 0, 0] as StepCounts })) : [];
  const all = [...campaigns, ...silent];

  const named = campaigns.filter((row) => row.tag !== null && row.counts[0] > 0);
  const visitors = named.reduce((sum, row) => sum + row.counts[0], 0);
  const orders = named.reduce((sum, row) => sum + row.counts[3], 0);
  const expected = (row: VisitorCampaign) => (visitors > 0 ? (row.counts[0] * orders) / visitors : 0);
  const weak = named
    .filter((row) => expected(row) >= EXPECTED_ORDERS_TO_NAME && row.counts[3] * 2 <= expected(row))
    .sort((a, b) => expected(b) - b.counts[3] - (expected(a) - a.counts[3]))[0];

  return {
    notices,
    verdict: weak
      ? `Look first at ${tagLabel(weak.tag, costs)}: ${formatCount(weak.counts[0])} visitors and ${weak.counts[3] === 0 ? "no orders" : weak.counts[3] === 1 ? "1 order" : `${formatCount(weak.counts[3])} orders`}, ${per100(weak.counts)} for every 100, against ${((orders / visitors) * 100).toFixed(1)} for all campaigns together.`
      : null,
    rows: all.map((row) => {
      const spend = spendCovers ? (costs.campaigns.find((campaign) => campaign.id === row.tag)?.spend ?? 0) : 0;
      return [tagLabel(row.tag, costs), ...stepCells(row.counts), spend > 0 && row.counts[0] > 0 ? `${(spend / row.counts[0]).toFixed(2)} EGP` : "Not known"];
    }),
  };
}
