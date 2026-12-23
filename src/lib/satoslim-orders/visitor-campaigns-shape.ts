import { COMMENT_CAMPAIGN } from "./comments/rules";
import { adCampaignLabel, SATOSLIM_MESSAGES_TAG, type AdCosts } from "./meta/ad-spend-shape";
import { formatCount } from "./summary-shape";
import { tiktokNameKey } from "./tiktok/spend-shape";
import { spanLabel, stepCells, type StepCounts, type VisitorCampaign } from "./visitor-steps-shape";

/**
 * WHICH CAMPAIGN BRINGS VISITORS WHO LEAVE (owner, 23 Dec 2026: "is this the best you can do?") — Google's visitors
 * beside what Meta and TikTok took, for the days Google has FINISHED only. Pure: no key, no network, no database.
 *
 * 🔒 IT CARRIES THE AD SPEND, so it is the Super Admin's alone (canSeeSatoslimAdSpend), like "What the Meta ads cost".
 *
 * 🔴 Visitors meet Meta's spend on the campaign NUMBER and TikTok's on the campaign's NAME, because that is what each one's
 * link carries. A campaign with no spend in Phoenix has no price: "Not known".
 */

/** A campaign is named only when, at the usual rate, its visitors should have brought this many orders. */
const EXPECTED_ORDERS_TO_NAME = 5;

/** A TikTok campaign by the name on its link; Meta's number is asked for first. */
const tiktokOf = (tag: string | null, tiktok: AdCosts | null) => (tag === null ? undefined : tiktok?.campaigns.find((candidate) => candidate.id === tiktokNameKey(tag)));

function tagLabel(tag: string | null, costs: AdCosts | null, tiktok: AdCosts | null): string {
  if (tag === null) return "No campaign on the link";
  const campaign = costs?.campaigns.find((candidate) => candidate.id === tag);
  if (campaign && costs) return adCampaignLabel(campaign, costs.campaigns);
  const named = tiktokOf(tag, tiktok);
  if (named) return `${named.name} · TikTok`;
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
  /** Meta's spend of exactly the finished days; null when Phoenix's own database could not be read. */
  costs: AdCosts | null;
  /** TikTok's, the same way. */
  tiktok: AdCosts | null;
}): VisitorCampaignsView {
  const { campaigns, finished, costs, tiktok } = input;
  if (!campaigns || !finished) return { notices: ["Google finishes a day within two days, and none of these days is finished yet."], verdict: null, rows: [] };

  const notices = [`${finished.from === finished.to ? `For ${spanLabel(finished.to)}` : `From ${spanLabel(finished.from)} to ${spanLabel(finished.to)}`}, the days Google has finished counting.`];
  // Spend of other days than the visitors' would make a wrong price, so it is not used at all.
  const covers = (held: AdCosts | null): held is AdCosts => held !== null && held.from === finished.from && held.to === finished.to;
  const [meta, tik] = [covers(costs) ? costs : null, covers(tiktok) ? tiktok : null];
  if (!meta) notices.push(`Phoenix does not hold Meta's spend for all of these days, so ${tik ? "its campaigns have no cost per visitor" : "no cost per visitor is shown"}.`);
  if (!tik && meta) notices.push("Phoenix does not hold TikTok's spend for all of these days, so its campaigns have no cost per visitor.");

  // A campaign that spent and brought no visitor Google knows is a line of its own, never left out.
  const seen = new Set(campaigns.map((row) => row.tag));
  const seenNames = new Set(campaigns.map((row) => (row.tag === null ? "" : tiktokNameKey(row.tag))));
  const silent = [...(meta?.campaigns ?? []).filter((campaign) => !seen.has(campaign.id)), ...(tik?.campaigns ?? []).filter((campaign) => !seenNames.has(campaign.id))]
    .filter((campaign) => campaign.spend > 0)
    .map((campaign) => ({ tag: campaign.id, counts: [0, 0, 0, 0] as StepCounts }));
  const all = [...campaigns, ...silent];
  // One TikTok name can be on two links in two spellings: its money is over the visitors of both.
  const visitorsOfName = (key: string) => campaigns.reduce((sum, row) => sum + (row.tag !== null && tiktokNameKey(row.tag) === key ? row.counts[0] : 0), 0);
  const priceOf = (row: VisitorCampaign) => {
    const metaSpend = meta?.campaigns.find((campaign) => campaign.id === row.tag)?.spend ?? 0;
    if (metaSpend > 0) return row.counts[0] > 0 ? metaSpend / row.counts[0] : null;
    const named = tiktokOf(row.tag, tik);
    const visitors = named ? visitorsOfName(named.id) : 0;
    return named && named.spend > 0 && visitors > 0 ? named.spend / visitors : null;
  };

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
      ? `Look first at ${tagLabel(weak.tag, costs, tiktok)}: ${formatCount(weak.counts[0])} visitors and ${weak.counts[3] === 0 ? "no orders" : weak.counts[3] === 1 ? "1 order" : `${formatCount(weak.counts[3])} orders`}, ${per100(weak.counts)} for every 100, against ${((orders / visitors) * 100).toFixed(1)} for all campaigns together.`
      : null,
    rows: all.map((row) => {
      const price = priceOf(row);
      return [tagLabel(row.tag, costs, tiktok), ...stepCells(row.counts), price === null ? "Not known" : `${price.toFixed(2)} EGP`];
    }),
  };
}
