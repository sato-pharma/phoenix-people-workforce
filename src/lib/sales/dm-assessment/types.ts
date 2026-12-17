// DM Assessment — the shapes the page reads. Pure types: no import reaches the database.
//
// Owner, 28 Nov 2026: "to assess district managers create a module KPIs" — double visits and their
// distribution over the reps, sales growth by each rep per brick per product, achievement, and the
// number of customers per product, for any window he picks, INCLUDING the months before a rep was
// hired ("I need to see the history before the rep sales and after he come"), and a brick's sales
// even when the brick then sat under another district ("Fayoum and Beni Suef were with Giza").

export type DmOption = {
  seatId: string;
  /** Target line code ("pedia", "cns", "anti_infective"). */
  lineCode: string;
  /** The closing's own line label ("Pedia"). */
  lineLabel: string;
  /** The district ("Upper Egypt 1"). */
  regionName: string;
  dmHrId: string | null;
  /** The DM's name, or "Vacant". Never an HR id. */
  dmName: string;
};

/** One sum of money against its target. `pct` is actual ÷ target, null when there is no target. */
export type AchievementFigure = { actual: number; target: number; pct: number | null };

export type AchievementMonth = AchievementFigure & {
  period: string;
  /** The area the closing reported that month — "Fayoum - Beni Suef" while the pair was folded. */
  areaLabel: string;
  /** The rep the closing credited that month, or "Vacant". */
  repThen: string;
  beforeHire: boolean;
};

/** The comparison basis: before vs since the hire month, or — with no month before hire inside the
 *  window — the earlier half of the window vs the later half. */
export type GrowthBasis = "hire" | "halves" | "none";

export type GrowthRow = {
  productCode: string;
  productName: string;
  /** Monthly averages over each side. Value in EGP. */
  beforeValue: number;
  afterValue: number;
  /** after ÷ before − 1. Null when the earlier side sold nothing. */
  growth: number | null;
  /** Units are one product's units — never added across products. */
  beforeUnits: number;
  afterUnits: number;
};

export type BrickMonth = {
  period: string;
  value: number;
  /** Where the closing booked the brick's sales that month (area name). */
  bookedArea: string;
  /** The district that owned that area that month. */
  region: string;
  beforeHire: boolean;
};

export type BrickAssessment = {
  brickId: string;
  brickName: string;
  /** All products' value — value adds across products, units never do. */
  beforeValue: number;
  afterValue: number;
  growth: number | null;
  products: GrowthRow[];
  months: BrickMonth[];
  /** True when, inside the window, this brick's sales were booked under another district. */
  movedDistrict: boolean;
};

export type CustomerRow = {
  productCode: string;
  productName: string;
  /** Distinct pharmacies that bought it in any month of the window. */
  windowCustomers: number;
  /** Average buying pharmacies per month on each side of the comparison. */
  beforeAvg: number | null;
  afterAvg: number | null;
};

/** One brick's buying pharmacies for one product, one count per month of the window (aligned with
 *  the payload's `months`). A month's count is the pharmacies that bought it that month, net of returns. */
export type CustomerGridBrick = { brickId: string; brickName: string; counts: number[] };

export type CustomerGridProduct = { productCode: string; productName: string; bricks: CustomerGridBrick[] };

/**
 * "Count of Customer for <product>" — the owner's pivot (28 Nov 2026: "as simple, as obvious, clear as
 * those … per product, per brick, per rep"). Each rep's area is a row summing its bricks; the Grand
 * Total column and row are SUMS of the monthly counts, exactly as his Excel pivot adds them — a
 * pharmacy that bought in three months counts three times there.
 */
export type CustomerPivotArea = {
  /** The rep's area(s) today ("Beni Suef"). */
  label: string;
  /** The rep, or "Vacant". */
  repName: string;
  counts: number[];
  total: number;
  bricks: { brickName: string; counts: number[]; total: number }[];
};

export type CustomerPivot = {
  productCode: string;
  productName: string;
  areas: CustomerPivotArea[];
  counts: number[];
  total: number;
};

/** One lane of a rep's plan against actual: AM or PM, never added together. */
export type PlanLane = {
  /** Customers on a SENT plan for the day — leave days he did not work out of it. */
  planned: number;
  /** Planned customers visited on their planned day, on a planned visit. */
  kept: number;
  /** Planned and not visited. */
  missed: number;
  /** Planned customers on a day HR approved his leave — neither kept nor missed. */
  onLeave: number;
  /** Planned, visited, but the visit still waits on a decision — never a miss, never kept yet. */
  waiting: number;
  /** kept ÷ planned, 0–100 with one decimal; null with nothing planned. */
  keptPct: number | null;
  /** Visits in this lane to customers not planned that day, decided or not — never in the kept share. */
  offPlan: number;
  /** Of those, still waiting on the manager or SFE. */
  offPlanWaiting: number;
  /** Of those, refused — they happened and never count. */
  offPlanRefused: number;
};

/**
 * The rep's plan against actual — Phoenix CRM's own Plan vs actual report, narrowed to the days since
 * the rep started (the window's first day, or the hire date) and through yesterday, a day not yet over
 * never being a miss. The plan belongs to the territory, so a day before the rep held it is left out.
 */
export type RepOwnPlan = {
  from: string;
  to: string;
  /** Days with a sent plan in the range. Zero means no plan was sent — never a 0% kept. */
  planDays: number;
  am: PlanLane;
  pm: PlanLane;
};

/** One call-rate lane of the rep's OWN visits: AM against 2 a day, PM against 10 — never added together, never averaged. */
export type OwnVisitLane = {
  /** Every visit he logged himself in the window, to today. */
  visits: number;
  /** Visits that score (verified, or submitted on a started Phoenix team) through yesterday, a working day's average. */
  rate: number | null;
  target: number;
  /** rate ÷ target, as a percentage. */
  attainmentPct: number | null;
  /** The rep works the other half of the day only: the visits are counted, the rate is not asked. */
  notAsked?: boolean;
};

/**
 * The visits the rep made HIMSELF — his own hr id on the visit, never the visits made in his area by
 * whoever held it before (owner, 30 Nov 2026: "the actual visits he himself made, not the visits done
 * in the area"). AM · PM · Pharmacies are three figures apart (the CRM golden rule).
 */
export type RepOwnVisits = {
  /** First day counted: the window's first day, or the 1st of his hire month when he joined later. */
  from: string;
  /** Last day of the visit counts: today. */
  to: string;
  /** Last day of the rate: yesterday (the call rate always scores through yesterday). */
  rateTo: string;
  /** Saturday–Wednesday days from `from` to `rateTo`, holidays out — the rate's denominator. */
  workingDays: number;
  am: OwnVisitLane;
  pm: OwnVisitLane;
  /** Pharmacy calls: counted apart, no target. */
  pharmacies: number;
  /** Visits saved on a customer not validated yet: they score nothing until it is. */
  awaitingValidation: number;
};

export type RepDoubleVisits = {
  visits: number;
  days: number;
  firstDate: string | null;
  lastDate: string | null;
  /** Of the DM's double visits in the window, the share this rep received. */
  share: number | null;
};

export type RepAssessment = {
  seatId: string;
  hrId: string | null;
  /** The rep's name, or "Vacant". */
  name: string;
  hireDate: string | null;
  /** The months of the window that fall before the hire month. */
  monthsBeforeHire: number;
  areaNames: string[];
  achievement: {
    months: AchievementMonth[];
    window: AchievementFigure;
    beforeHire: AchievementFigure | null;
    sinceHire: AchievementFigure | null;
  };
  growth: {
    basis: GrowthBasis;
    beforeLabel: string;
    afterLabel: string;
    products: GrowthRow[];
    total: { beforeValue: number; afterValue: number; growth: number | null };
  };
  bricks: BrickAssessment[];
  customers: CustomerRow[];
  customerGrid: CustomerGridProduct[];
  doubleVisits: RepDoubleVisits;
  /** His own field visits; null for a vacant seat, or when the visits could not be read. */
  ownVisits: RepOwnVisits | null;
  ownPlan: RepOwnPlan | null;
};

export type DmDoubleVisitSummary = {
  totalVisits: number;
  activeDays: number;
  repsVisited: number;
  teamReps: number;
  /** Reps visited ÷ reps on the team — the roster, not the CRM's own team guess. */
  coveragePct: number | null;
  /** Visits to people who are not on his roster today (a rep moved away, another district's rep). */
  outsideRoster: { name: string; visits: number }[];
};

export type DmAssessmentPayload = {
  dm: DmOption;
  from: string;
  to: string;
  /** Months of the window the page counts: history before July, and published closings from July. */
  months: string[];
  /** Months asked for that are not counted, and why. */
  skippedMonths: { period: string; reason: string }[];
  /**
   * Months of the window whose line closing is not published yet: their SALES are withheld everywhere on the
   * page (never a 0), while their visits count. 🔴 Never put one of these in `months`.
   */
  withheldMonths: string[];
  /** The days the double visits are counted over: from the window's first month to TODAY, whatever month the sales stop at. */
  visitWindow: { from: string; to: string } | null;
  team: {
    achievement: AchievementFigure;
    reps: number;
    vacantSeats: number;
  };
  doubleVisits: DmDoubleVisitSummary;
  /** False when the reps' own visits could not be read — the section says so, never a row of zeros. */
  ownVisitsRead: boolean;
  /** False when a holiday month could not be read, so a rate's denominator may hold a holiday. */
  ownVisitsHolidaysComplete: boolean;
  /** False when the Phoenix CRM plans could not be read — the section says so, never a zero. */
  ownPlanRead: boolean;
  /** False when HR's approved leave could not be read, so a leave day may read as missed. */
  ownPlanLeaveRead: boolean;
  reps: RepAssessment[];
  /** One pivot per product, the best-bought first. */
  customerPivots: CustomerPivot[];
};

export type DmAssessmentPage =
  | { ok: true; options: DmOption[]; payload: DmAssessmentPayload; availableMonths: string[] }
  | { ok: false; options: DmOption[]; availableMonths: string[]; message: string };
