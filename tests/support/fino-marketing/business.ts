/** The business group's answers with made-up people and figures: a full one, an empty one, and one for each press. */
import * as business from "@/lib/fino/marketing/business-answers.ts";
import type { FinoAnswer, FinoText } from "@/lib/fino/types.ts";

const today = "2026-12-28";
const href = "/employee-portals/made-up";
const name = (en: string, ar: string): FinoText => ({ ar, en });
const SHERIF = name("Sherif Adel", "شريف عادل");
const RANA = name("Rana Fawzy", "رنا فوزي");
const MONA = name("Mona Adel", "منى عادل");
const HANY = name("Hany Samir", "هاني سمير");
const FOUAD = "Dr Samy Fouad";
const FINANCE = business.deskText(business.stepText("Finance Execution"), HANY);

const steps = (status: string, note: string | null = null) =>
  business.requestStepsAnswer({
    cost: 3500,
    customer: FOUAD,
    href,
    next: ["mreq"],
    page: "Marketing Requests",
    products: ["Guamusin", "Ivyronc"],
    sent: "2026-12-20",
    status,
    steps: [
      { day: "2026-12-21", note: null, status: "approved", step: business.stepText("National Sales Manager Approval"), who: SHERIF },
      { day: status === "returned" ? "2026-12-22" : null, note, status: status === "returned" ? "returned" : "current", step: business.stepText("Marketing Review"), who: RANA },
      { day: null, note: null, status: "pending", step: business.stepText("CEO Approval"), who: MONA },
    ],
    today,
  });

const own = { cost: 3500, customer: FOUAD, id: "11", invoiceLate: 0, products: ["Guamusin"], since: "2026-12-20", status: "pending_approval", where: FINANCE };
const money = { cost: 3500, customer: FOUAD, goal: 35000, id: "11", line: "Pedia", months: 3, paid: "2026-09-02", result: "behind", sales: 1200 };
const tracked = { by: SHERIF, cost: 3500, customer: FOUAD, id: "11", paid: "2026-09-02", products: ["Guamusin", "Ivyronc"], result: "behind", sales: 1200, status: "active" };
const pace = { code: "pedia|GU001", expected: 40000, name: "Guamusin", reach: 0.62, sold: 90000, target: 210000 };
const months = { closed: ["2026-10", "2026-11"], open: ["2026-12"], period: "2026-Q4" };
const manager = { code: "pedia|SEAT-1", name: SHERIF, place: "Delta 1", reach: 75.92, sales: 3846955, spent: 82600 };
const customer = { by: RANA, id: "21", missing: [business.CUSTOMER_PHOTO, name("Nile Pharmacy: No location", "Nile Pharmacy: مفيش موقع")], name: FOUAD, pharmacies: [{ missing: business.gapText("Pharmacy has no location"), name: "Nile Pharmacy", store: "Ibn Sina" }, { missing: null, name: "Delta Pharmacy", store: "Pharma Overseas" }] };
const sheet = { due: "2026-12-20", late: true, status: null, text: "Print the new folder", type: business.kindText("promotional", "Promotional materials") };
const activity = { area: "Nasr City", closed: "2026-11", day: "2026-10-19", href, products: ["Ivyronc"], status: "approved", title: "Speaker meeting", today, waiting: null };
const month = { after: false, area: 41000, brick: 9000, line: "Pedia", month: "2026-09" };
const trial = { conditions: ["Epilepsy"], ends: "2027-03", patients: 60, phase: "Phase 3", products: ["Conviban"], researcher: null, sites: ["Cairo University"], sponsor: "Cairo University", starts: "2026-06-01", status: business.trialText("Running"), title: "Topiramate in children", tried: ["Topiramate"], updated: "2026-12-01" };
const packRow = { cheaper: 3, code: "w|1", each: 1.3, high: 4.1, low: 0.6, name: "Conviban 25 mg, 30 tablets", old: false, others: 7, price: 39, product: "Conviban" };
const news = { day: "2026-12-24", headline: "Conviban 25 mg: price cut", ours: true, product: "Conviban", topic: "price" };

export const DRAWN: Record<string, FinoAnswer[]> = {
  baware: [
    business.awarenessAnswer({ activities: [{ area: "Nasr City", cost: 41920, day: "2026-10-19", id: "31", products: ["Ivyronc"], status: "approved", title: "Speaker meeting" }], href, today }),
    business.awarenessAnswer({ activities: [], href, today }),
    business.activityAnswer({ ...activity, months: [month, { ...month, after: true, area: 52000, brick: 0, month: "2026-10" }] }),
    business.activityAnswer({ ...activity, months: [month, { ...month, line: "CNS" }] }),
    business.activityAnswer({ ...activity, closed: null, months: [], status: "pending_ceo", waiting: MONA }),
  ],
  bawait: [
    business.awarenessInboxAnswer({ answered: 5, href, open: [{ by: SHERIF, cost: 20000, id: "31", mine: true, since: "2026-12-20", title: "Speaker meeting", where: RANA }, { by: SHERIF, cost: 500, id: "32", mine: false, since: null, title: "Conference", where: RANA }], recent: [], today }),
    business.awarenessInboxAnswer({ answered: 5, href, open: [], recent: [{ by: SHERIF, cost: 20000, id: "31", since: "2026-12-07", status: "approved", title: "Speaker meeting" }], today }),
    business.awarenessInboxAnswer({ answered: 0, href, open: [], recent: [], today }),
  ],
  bceo: [
    business.ceoApprovalsAnswer({ from: "2026-12-01", href, requests: [{ approved: "2026-12-07", by: SHERIF, cost: 2500, customer: FOUAD, earlier: false, id: "11", money: "executed" }, { approved: "2026-08-04", by: RANA, cost: 5500, customer: FOUAD, earlier: true, id: "12", money: "held" }], today }),
    business.ceoApprovalsAnswer({ from: "2026-12-01", href, requests: [], today }),
    steps("pending_approval"),
  ],
  bcome: [business.comingRequestsAnswer({ href, requests: [{ by: SHERIF, cost: 2500, customer: FOUAD, id: "11", since: "2026-12-26", where: FINANCE }], today }), business.comingRequestsAnswer({ href, requests: [], today }), steps("pending_approval")],
  bcust: [
    business.customerReturnAnswer({ cost: 3500, customers: [{ cost: 3500, name: FOUAD, requests: 2, sales: 1200, waiting: 1 }], href, requests: 2, sales: 1200, salesUntil: "2026-11", today }),
    business.customerReturnAnswer({ cost: 0, customers: [], href, requests: 0, sales: 0, salesUntil: null, today }),
    business.customerRequestsAnswer({ customer: FOUAD, href, requests: [tracked, { ...tracked, paid: null, result: "awaiting_data" }], sales: 1200, today }),
    steps("active"),
  ],
  bdist: [
    business.reviewAnswer({ from: "2026-07", href, lines: [{ name: "Pedia", reach: 50.17, sales: 13101153 }], managers: [manager, { ...manager, code: "pedia|SEAT-2", name: MONA, reach: 32.1 }, { ...manager, code: "pedia|SEAT-3", name: HANY, reach: null }], to: "2026-11", today }),
    business.reviewAnswer({ from: "2026-07", href, lines: [{ name: "Pedia", reach: 0, sales: 0 }, { name: "CNS", reach: 0, sales: 0 }], managers: [], to: "2026-11", today }),
    business.reviewClosedAnswer({ href, reason: "none" }),
    business.reviewClosedAnswer({ href, reason: "unpublished" }),
    business.reviewManagerAnswer({ areas: [{ name: "Mahalla", reach: 103.85, reps: [RANA, HANY], sales: 1088229, spent: 0 }, { name: "Tanta", reach: null, reps: [], sales: 900, spent: 500 }], href, manager }),
  ],
  bdone: [
    business.decidedRequestsAnswer({ cut: true, href, requests: [{ by: SHERIF, cost: 1000, customer: FOUAD, id: "11", mine: "approved", now: "awaiting_next_stage", since: "2026-12-27", waiting: FINANCE }, { by: RANA, cost: 900, customer: FOUAD, id: "12", mine: "returned", now: "returned", since: null, waiting: null }], today }),
    business.decidedRequestsAnswer({ cut: false, href, requests: [], today }),
    steps("returned", "The pharmacy code is wrong"),
  ],
  begypt: [
    business.egyptTrialsAnswer({ checked: "2026-12-27", failed: 0, href, today, trials: [{ id: "NCT1", ours: true, products: ["Conviban"], sites: ["Cairo University"], status: business.trialText("Running"), title: "Topiramate in children" }] }),
    business.egyptTrialsAnswer({ checked: null, failed: 1, href, today, trials: [] }),
    business.trialAnswer({ href, today, trial }),
    business.trialAnswer({ href, today, trial: { ...trial, conditions: [], ends: null, patients: null, phase: null, sites: [], sponsor: null, starts: null, tried: [], updated: null } }),
  ],
  bfeed: [
    business.feedbackAnswer({ forms: 3, href, reps: [{ area: "October", code: "ZZ-1", gaps: [business.remarkText("giveaways", "Usage of giveaways")], last: "2026-12-15", name: RANA, visits: 2 }, { area: null, code: "ZZ-2", gaps: [], last: "2026-12-02", name: HANY, visits: 1 }], teamGap: { reps: 1, text: business.remarkText("giveaways", "Usage of giveaways") }, today }),
    business.feedbackAnswer({ forms: 0, href, reps: [], teamGap: null, today }),
    business.feedbackRepAnswer({ advice: "Ask for the order", by: SHERIF, href, last: "2026-12-15", name: RANA, ratings: [{ before: null, now: "poor", strong: false, text: business.remarkText("giveaways", "Usage of giveaways") }, { before: "good", now: "excellent", strong: true, text: business.remarkText("samples", "Usage of samples") }], today, visits: 2 }),
    business.feedbackRepAnswer({ advice: null, by: SHERIF, href, last: "2026-12-15", name: RANA, ratings: [], today, visits: 1 }),
  ],
  bloss: [
    business.lossAnswer({ cut: false, href, requests: [money, { ...money, id: "12", result: "no_data", sales: 0 }, { ...money, id: "13", sales: 9000 }], today, total: 20 }),
    business.lossAnswer({ cut: false, href, requests: [], today, total: 4 }),
    business.lossAnswer({ cut: false, href, requests: [], today, total: 0 }),
    business.moneyCardAnswer({ href, request: money, today }),
    business.moneyCardAnswer({ href, request: { ...money, paid: null, result: "awaiting_data" }, today }),
  ],
  bmine: [
    business.ownRequestsAnswer({ href, requests: [own, { ...own, id: "12", invoiceLate: 28, status: "active", where: name("Approved and paid", "اتوافق عليه واتصرف") }, { ...own, id: "13", products: [], since: null, status: "draft", where: business.statusText("draft") }], today }),
    business.ownRequestsAnswer({ href, requests: [], today }),
    steps("returned", "Add the invoice"),
  ],
  bnews: [business.marketNewsAnswer({ failed: false, href, items: [news], today, total: 1 }), business.marketNewsAnswer({ failed: true, href, items: [], today, total: 0 })],
  bopen: [
    business.openRequestsAnswer({ href, requests: [{ by: SHERIF, cost: 30000, customer: FOUAD, id: "11", since: "2026-12-20", status: "pending_approval", where: FINANCE }, { by: RANA, cost: 900, customer: FOUAD, id: "12", since: null, status: "returned", where: business.statusText("returned") }], today }),
    business.openRequestsAnswer({ href, requests: [], today }),
    steps("pending_approval"),
  ],
  border: [
    business.directOrdersAnswer({ href, orders: [{ forMe: true, id: "41", pharmacy: "Nile Pharmacy", products: "Lacto 1 (72)", since: "2026-12-20", status: "pending_approval", value: 9000 }, { forMe: false, id: "42", pharmacy: "Delta Pharmacy", products: "Lacto 2 (24)", since: null, status: "finance", value: 4000 }], today, waiting: 1 }),
    business.directOrdersAnswer({ href, orders: [], today, waiting: 0 }),
    business.directOrderStepsAnswer({ href, pharmacy: "Nile Pharmacy", products: ["Lacto 1 (72)"], status: "pending_approval", steps: [{ day: "2026-12-21", note: null, status: "approved", step: business.stepText("District Manager"), who: SHERIF }, { day: null, note: null, status: "pending", step: business.stepText("CEO"), who: MONA }], today, value: 9000 }),
    business.directOrderStepsAnswer({ href, pharmacy: "Nile Pharmacy", products: [], status: "rejected", steps: [{ day: "2026-12-21", note: "Too much bonus", status: "rejected", step: business.stepText("CEO"), who: MONA }], today, value: 9000 }),
  ],
  bpace: [
    business.paceAnswer({ ...months, href, products: [pace, { ...pace, code: "pedia|IV001", name: "Ivyronc", reach: null, target: null }], today }),
    business.paceAnswer({ closed: [], href, open: [], period: "2026-Q4", products: [], today }),
    business.paceProductAnswer({ ...months, history: [{ boxes: 1849, month: "2026-10" }], href, line: "Pedia", product: pace, reps: [{ boxes: 145, bricks: 3, manager: SHERIF, name: RANA }, { boxes: 12, bricks: 1, manager: null, name: null }], today }),
    business.paceProductAnswer({ ...months, history: [], href, line: "Pedia", product: { ...pace, reach: null, target: null }, reps: [], today }),
  ],
  bplan: [
    business.functionsTeamAnswer({ href, month: "2026-12", people: [{ code: "ZZ-1", done: 2, items: 15, late: 4, name: SHERIF, opened: true, unsaid: 13 }, { code: "ZZ-2", done: 0, items: 0, late: 0, name: MONA, opened: false, unsaid: 0 }], today }),
    business.functionsTeamAnswer({ href, month: "2026-12", people: [], today }),
    business.functionsSheetAnswer({ figures: { done: 1, items: 2, late: 1, unsaid: 1 }, href, items: [sheet, { ...sheet, due: null, late: false, status: "done" }], month: "2026-12", own: false, today, who: SHERIF }),
    business.functionsSheetAnswer({ figures: { done: 0, items: 0, late: 0, unsaid: 0 }, href, items: [], month: "2026-12", own: true, today, who: SHERIF }),
  ],
  bprice: [
    business.pricesAnswer({ failed: false, href, packs: [packRow, { ...packRow, cheaper: 0, code: "w|2", each: null, high: null, low: null, others: 0 }], unmatched: ["Tigogrow"] }),
    business.pricesAnswer({ failed: true, href, packs: [], unmatched: [] }),
    business.pricePackAnswer({ href, name: packRow.name, packs: [{ each: 0.6, maker: "Nile Company", name: "Topnotch 25 mg", ours: false, price: 6 }, { each: null, maker: "—", name: packRow.name, ours: true, price: 39 }], size: "Tablets and capsules, 25 mg" }),
  ],
  bprod: [
    business.productReturnAnswer({ cost: 3500, goal: 35000, href, products: [{ code: "GU001", cost: 3500, goal: 35000, name: "Guamusin", requests: 1, sales: 1200 }], requests: 1, sales: 1200, waiting: 1 }),
    business.productReturnAnswer({ cost: 0, goal: 0, href, products: [], requests: 0, sales: 0, waiting: 0 }),
    business.productRequestsAnswer({ cost: 3500, cut: true, href, product: "Guamusin", requests: [money], sales: 1200, today }),
  ],
  brep: [
    business.paceRepsAnswer({ company: false, href, period: "2026-Q4", reps: [{ expected: 40000, key: "ZZ-1", name: RANA, reach: 0.7, sold: 90000, target: 186000 }], today }),
    business.paceRepsAnswer({ company: true, href, period: "2026-Q4", reps: [], today }),
    business.paceRepAnswer({ half: { names: "Guamusin and Ivyronc", reach: 0.41 }, href, period: "2026-Q4", products: [pace], rep: RANA, today }),
    business.paceRepAnswer({ half: null, href, period: "2026-H2", products: [], rep: RANA, today }),
  ],
  bsay: [
    business.commentsAnswer({ answered: 0, comments: [{ day: "2026-12-22", health: true, platform: "Facebook", text: "مناسب للسكر؟" }], href, today, total: 1, working: false }),
    business.commentsAnswer({ answered: 4, comments: [], href, today, total: 0, working: true }),
  ],
  bval: [
    business.validationAnswer({ customers: [customer, { ...customer, id: "22", missing: [] }], href }),
    business.validationAnswer({ customers: [{ ...customer, missing: [] }], href }),
    business.validationAnswer({ customers: [], href }),
    business.validationCustomerAnswer({ customer, href }),
    business.validationCustomerAnswer({ customer: { ...customer, missing: [] }, href }),
  ],
  bwatch: [
    business.watchedRequestsAnswer({ href, names: ["Guamusin", "Ivyronc"], requests: [{ by: SHERIF, cost: 1500, customer: FOUAD, id: "11", now: "in_flight", products: ["Guamusin"], since: "2026-12-26", waiting: FINANCE }, { by: RANA, cost: 900, customer: FOUAD, id: "12", now: "approved", products: ["Ivyronc"], since: "2026-12-01", waiting: null }], summary: { approved: 1, cancelled: 0, moving: 1, rejected: 0, returned: 0 }, today }),
    business.watchedRequestsAnswer({ href, names: ["Guamusin"], requests: [], summary: { approved: 0, cancelled: 0, moving: 0, rejected: 0, returned: 0 }, today }),
    steps("pending_approval"),
  ],
  bwho: [
    business.requestersAnswer({ approved: 97600, asked: 124600, href, people: [{ approved: 97600, asked: 124600, code: "ZZ-1", name: SHERIF, requests: 16, sales: 607, waiting: 3 }], sales: 607, salesUntil: "2026-11", today }),
    business.requestersAnswer({ approved: 0, asked: 0, href, people: [], sales: 0, salesUntil: null, today }),
    business.requesterAnswer({ href, name: SHERIF, requests: [tracked, { ...tracked, id: "12", status: "returned" }] }),
    steps("rejected"),
  ],
};
