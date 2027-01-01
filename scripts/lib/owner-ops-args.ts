// scripts/lib/owner-ops-args.ts
// ---------------------------------------------------------------------------
// THE COMMAND LINE OF scripts/owner-ops.ts, AND NOTHING ELSE — no imports, no database, no env.
//
// Kept apart from the runner so tests/owner-ops-runner.test.ts can pin the one rule that matters
// most here without a database: 🔴 A RUN IS A DRY RUN UNLESS THE LITERAL TOKEN `--apply` IS ON THE
// COMMAND LINE. `--apply=yes`, `--Apply`, `--aply` and `apply` (no dashes) never turn a dry run into a
// write; the first is refused here and the rest by the runner's unknown-flag gate or as a stray word.
//
// Each job takes only its own flags. A flag that belongs to another job is refused rather than ignored
// (`merge-venues --lat 31` is somebody who meant a different job), and a value flag given twice is
// refused rather than "last one wins".
// ---------------------------------------------------------------------------

export const OWNER_OPS_JOBS = ["link-doctor", "merge-venues", "merge-customers", "remove-customer-pharmacy", "rename-marketing-customer", "pin-pharmacy", "load-crm-list", "seat-in-building", "add-camera-boards", "confirm-seated", "close-camera-items", "tablet-agents", "start-tablet-agent", "bind-tablet-agent", "revoke-tablet-agent", "match-app-version", "lock-rep-tablets", "sync-insurance-master", "end-insurance-cover", "reinstate-insurance-cover", "reject-expense", "approve-rejected-expense", "file-hiring-documents", "hiring-facts", "enter-missed-visits", "restore-crm-validation", "approve-crm-validation", "reject-crm-validation", "approve-offplan-visit", "approve-crm-building", "crm-building-no-timetable", "support-reply", "enter-request-visits", "crm-same-customer", "approve-crm-full-name", "refuse-crm-full-name", "rename-crm-customer", "move-crm-place", "remove-crm-pharmacy", "crm-photo-watch", "crm-photo-apply", "replace-venue-codes", "remove-pushed-day", "payroll-deduction", "change-manager", "record-resignation", "part-time", "make-film", "film-file", "finish-crm-proof"] as const;
export type OwnerOpsJob = (typeof OWNER_OPS_JOBS)[number];

/** Every flag the runner knows, for refuseUnknownFlags. */
export const OWNER_OPS_FLAGS = [
  "--amount",
  "--app",
  "--apply",
  "--body",
  "--building",
  "--claim",
  "--codes",
  "--customer",
  "--customers",
  "--date",
  "--employee",
  "--half",
  "--help",
  "--hr-id",
  "--install",
  "--items",
  "--lat",
  "--link",
  "--lng",
  "--loser",
  "--manager",
  "--month",
  "--name",
  "--out",
  "--pharmacy",
  "--photo",
  "--reason",
  "--request",
  "--retired",
  "--review",
  "--seat",
  "--source",
  "--survivor",
  "--tablet",
  "--text-file",
  "--ticket",
  "--visit",
  "--waiting",
  "-h",
] as const;

const VALUE_FLAGS_BY_JOB: Record<OwnerOpsJob, readonly string[]> = {
  "link-doctor": ["--body"],
  "merge-venues": ["--survivor", "--loser", "--reason", "--employee"],
  "merge-customers": ["--survivor", "--retired", "--reason"],
  "finish-crm-proof": ["--customers"],
  "remove-customer-pharmacy": ["--customer", "--pharmacy", "--reason"],
  "rename-marketing-customer": ["--customer", "--name"],
  "pin-pharmacy": ["--pharmacy", "--lat", "--lng", "--employee"],
  "load-crm-list": ["--seat", "--body"],
  "seat-in-building": ["--seat", "--building", "--customers", "--reason"],
  "add-camera-boards": ["--building", "--items"],
  "confirm-seated": ["--building", "--customers"],
  "close-camera-items": ["--items", "--reason"],
  "tablet-agents": [],
  "start-tablet-agent": ["--tablet"],
  "bind-tablet-agent": ["--install", "--tablet"],
  "revoke-tablet-agent": ["--install", "--reason"],
  "match-app-version": ["--app"],
  "lock-rep-tablets": [],
  "sync-insurance-master": [],
  "end-insurance-cover": ["--employee"],
  "reinstate-insurance-cover": ["--employee"],
  "reject-expense": ["--claim", "--reason"],
  "approve-rejected-expense": ["--claim", "--reason"],
  "remove-pushed-day": ["--employee", "--date"],
  "payroll-deduction": ["--month", "--employee", "--amount", "--reason"],
  "file-hiring-documents": ["--employee", "--body"],
  "hiring-facts": ["--employee", "--body"],
  "enter-missed-visits": ["--seat", "--body"],
  "restore-crm-validation": ["--review", "--name"],
  "approve-crm-validation": ["--review"],
  "reject-crm-validation": ["--review", "--reason"],
  "approve-offplan-visit": ["--visit"],
  "approve-crm-building": ["--building"],
  "crm-building-no-timetable": ["--building"],
  "support-reply": ["--ticket", "--text-file"],
  "enter-request-visits": ["--request", "--employee", "--customers"],
  "crm-same-customer": ["--waiting", "--source"],
  "approve-crm-full-name": ["--customer"],
  "refuse-crm-full-name": ["--customer"],
  "rename-crm-customer": ["--customer", "--name"],
  "move-crm-place": ["--customer", "--lat", "--lng", "--reason"],
  "remove-crm-pharmacy": ["--link"],
  "crm-photo-watch": ["--customer", "--photo"],
  "crm-photo-apply": ["--customer"],
  "replace-venue-codes": ["--pharmacy", "--codes"],
  "change-manager": ["--hr-id", "--manager"],
  "record-resignation": ["--hr-id", "--date"],
  "part-time": ["--hr-id", "--half"],
  "make-film": ["--body"],
  "film-file": ["--out"],
};

/** A Phoenix CRM place photo as its slot names it: <seat>/<yyyy>/<mm>/place/<uuid>.jpg (test/ never). */
export const CRM_PLACE_PHOTO_PATH = /^SEAT-[A-Z0-9-]+\/\d{4}\/\d{2}\/place\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/;

/** A tablet's number as Headwind holds it — PHX-TAB-0008. Never a database row id. */
const TABLET_NUMBER = /^[A-Z0-9][A-Z0-9-]{2,39}$/i;

/** The database's own ceiling on one seating list (phoenix_crm_seat_waiting_customers_in_venue). */
export const SEAT_IN_BUILDING_MAX_CUSTOMERS = 60;

/**
 * Egypt's box, generously. A pin outside it is refused: usually latitude and longitude swapped. The two
 * ranges OVERLAP, so this catches a swap only where it lands outside Egypt (Aswan, 24.09 / 32.90, swapped
 * is latitude 32.90); a swapped Cairo or Delta pin (29.95 / 31.25) still reads as a place in Egypt, which
 * is why the runner prints the pin row and the proof read for a human to look at.
 */
export const EGYPT_LATITUDE_RANGE = [21.5, 32] as const;
export const EGYPT_LONGITUDE_RANGE = [24.5, 37] as const;

/**
 * An HR id as the employee master holds one: letters, then usually a dash and a number (PD-0043, A-3),
 * and a few senior seats with letters only (AA, the CEO; AB). Never a name.
 */
const HR_ID = /^[A-Za-z]{1,4}(?:-\d{1,5})?$/;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A customer key the request-visits list prints: a rep customer's id, or a manager list's c:/m: and an id. */
const NAMED_VISIT_KEY = /^(?:[cm]:)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type OwnerOpsPlan =
  | { job: "link-doctor"; apply: boolean; bodyPath: string }
  | { job: "merge-venues"; apply: boolean; survivorId: string; loserId: string; reason: string; employeeHrId: string | null }
  | { job: "finish-crm-proof"; apply: boolean; customerCodes: string[] }
  | { job: "merge-customers"; apply: boolean; survivorId: string; retiredId: string; reason: string }
  | { job: "remove-customer-pharmacy"; apply: boolean; customerId: string; pharmacyId: string; reason: string }
  | { job: "rename-marketing-customer"; apply: boolean; customerId: string; name: string }
  | { job: "pin-pharmacy"; apply: boolean; pharmacyId: string; latitude: number; longitude: number; employeeHrId: string | null }
  | { job: "load-crm-list"; apply: boolean; seatId: string; bodyPath: string }
  | { job: "seat-in-building"; apply: boolean; seatId: string; buildingId: string; customerIds: string[]; reason: string }
  | { job: "add-camera-boards"; apply: boolean; buildingId: string; itemIds: string[] }
  | { job: "confirm-seated"; apply: boolean; buildingId: string; customerIds: string[] }
  | { job: "close-camera-items"; apply: boolean; itemIds: string[]; reason: string }
  | { job: "tablet-agents"; apply: boolean }
  | { job: "start-tablet-agent"; apply: boolean; deviceNumber: string }
  | { job: "bind-tablet-agent"; apply: boolean; installId: string; deviceNumber: string }
  | { job: "revoke-tablet-agent"; apply: boolean; installId: string; reason: string }
  | { job: "match-app-version"; apply: boolean; applicationId: number }
  | { job: "lock-rep-tablets"; apply: boolean }
  | { job: "sync-insurance-master"; apply: boolean }
  | { job: "end-insurance-cover"; apply: boolean; hrIds: string[] }
  | { job: "reinstate-insurance-cover"; apply: boolean; hrIds: string[] }
  | { job: "reject-expense"; apply: boolean; requestId: number; reason: string }
  | { job: "approve-rejected-expense"; apply: boolean; requestId: number; reason: string }
  | { job: "remove-pushed-day"; apply: boolean; hrIds: string[]; date: string }
  | { job: "payroll-deduction"; apply: boolean; month: number; year: number; hrId: string; amount: number; reason: string }
  | { job: "file-hiring-documents"; apply: boolean; hrId: string; bodyPath: string }
  | { job: "hiring-facts"; apply: boolean; hrId: string; bodyPath: string }
  | { job: "change-manager"; apply: boolean; hrId: string; managerHrId: string }
  | { job: "record-resignation"; apply: boolean; hrId: string; lastWorkingDate: string }
  | { job: "part-time"; apply: boolean; hrId: string; workHalf: "full_day" | "am_only" | "pm_only" }
  | { job: "make-film"; apply: boolean; bodyPath: string }
  | { job: "film-file"; apply: boolean; outPath: string | null }
  | { job: "enter-missed-visits"; apply: boolean; seatId: string; bodyPath: string }
  | { job: "restore-crm-validation"; apply: boolean; reviewId: string; name: string | null }
  | { job: "approve-crm-validation"; apply: boolean; reviewId: string }
  | { job: "reject-crm-validation"; apply: boolean; reviewId: string; reason: string }
  | { job: "approve-offplan-visit"; apply: boolean; visitId: string }
  | { job: "approve-crm-building"; apply: boolean; buildingId: string }
  | { job: "crm-building-no-timetable"; apply: boolean; buildingId: string }
  | { job: "support-reply"; apply: boolean; ticketNumber: number; textPath: string }
  | { job: "enter-request-visits"; apply: boolean; requestId: string | null; employeeHrId: string | null; customerKeys: string[] | null }
  | { job: "crm-same-customer"; apply: boolean; waitingCustomerId: string; sourceCustomerId: string }
  | { job: "approve-crm-full-name"; apply: boolean; customerId: string }
  | { job: "refuse-crm-full-name"; apply: boolean; customerId: string }
  | { job: "rename-crm-customer"; apply: boolean; customerId: string; name: string }
  | { job: "move-crm-place"; apply: boolean; customerId: string; latitude: number; longitude: number; reason: string }
  | { job: "remove-crm-pharmacy"; apply: boolean; linkId: string }
  | { job: "crm-photo-watch"; apply: boolean; customerId: string; photoPath: string }
  | { job: "crm-photo-apply"; apply: boolean; customerId: string }
  | { job: "replace-venue-codes"; apply: boolean; pharmacyId: string; codes: Array<{ distributorCode: string; customerCode: string }> };

/** A distributor's short code as Source of Sales keys it (EG, PS, IS-S). */
const DISTRIBUTOR_CODE = /^[A-Za-z][A-Za-z0-9_-]{0,19}$/;
/** One distributor customer code, kept EXACTLY as the distributor writes it — leading zeros are part of it. */
const CUSTOMER_CODE = /^[A-Za-z0-9][A-Za-z0-9-]{0,39}$/;

/**
 * payroll-deduction's own refusal: the amount is the employee's WHOLE figure on "Any more deductions?",
 * so saving it over a different one would silently drop a deduction approved in the Deductions module
 * (the step pre-fills those) or one somebody typed. Nothing shown, or the very figure asked for, is
 * free to save. Money is kept to the piastre, so two figures within half of one are the same figure.
 */
export function writesOverAnotherFigure(shown: number | null | undefined, amount: number): boolean {
  const current = typeof shown === "number" && Number.isFinite(shown) ? shown : 0;
  return Math.abs(current) >= 0.005 && Math.abs(current - amount) >= 0.005;
}

/** The most visits one run enters — a week of a rep's paper sheets, never a bulk history load. */
export const MISSED_VISITS_MAX_PER_RUN = 60;

/** One visit off a rep's paper sheet, as the Super Admin's "Enter a missed record" panel takes it. */
export type MissedVisitRow = {
  date: string;
  customerId: string;
  planned: boolean;
  /** "14:30" or null — the panel's own default (noon) stands in when the sheet gives no time. */
  time: string | null;
  comment: string | null;
  /** Required on an unplanned visit: the manager who decides it reads why. */
  reason: string | null;
  /** The name as the sheet wrote it, printed beside the list's own name so a human can see the match. */
  sheetName: string | null;
};

const HH_MM = /^([01]?\d|2[0-3]):[0-5]\d$/;

/**
 * The enter-missed-visits body: {"visits":[{"date","customerId","planned", "time"?, "comment"?, "reason"?,
 * "sheetName"?}]}. A single visit, entered as the rep's own — never a double or a chain, which need the
 * person who went with him and a paper sheet does not say. 🔴 "planned" is REQUIRED and never defaulted:
 * it is the owner's choice (missed-records.ts), and an unplanned visit waits in the manager's queue.
 * One customer once a day, as the database's phoenix_crm_visits_one_a_day holds.
 */
export function parseMissedVisitsBody(raw: unknown): { ok: true; visits: MissedVisitRow[] } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "the body must be a JSON object with a visits list" };
  const extra = Object.keys(raw as Record<string, unknown>).filter((key) => key !== "visits");
  if (extra.length > 0) return { ok: false, error: `the body takes only "visits", not ${extra.join(", ")}` };
  const list = (raw as Record<string, unknown>).visits;
  if (!Array.isArray(list) || list.length === 0) return { ok: false, error: "visits must be a list naming at least one visit" };
  if (list.length > MISSED_VISITS_MAX_PER_RUN) return { ok: false, error: `at most ${MISSED_VISITS_MAX_PER_RUN} visits in one run` };
  const known = new Set(["date", "customerId", "planned", "time", "comment", "reason", "sheetName"]);
  const seen = new Set<string>();
  const visits: MissedVisitRow[] = [];
  for (const [index, entry] of list.entries()) {
    const at = `visit ${index + 1}`;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return { ok: false, error: `${at} must be an object` };
    const row = entry as Record<string, unknown>;
    const unknown = Object.keys(row).filter((key) => !known.has(key));
    if (unknown.length > 0) return { ok: false, error: `${at}: ${unknown.join(", ")} is not a field (a single visit only — no double, chain or products here)` };
    const date = typeof row.date === "string" ? row.date.trim() : "";
    if (!ISO_DATE.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return { ok: false, error: `${at}: date must be written 2026-11-14` };
    const customerId = typeof row.customerId === "string" ? row.customerId.trim().toLowerCase() : "";
    if (!UUID.test(customerId)) return { ok: false, error: `${at}: customerId must be the customer's id (a uuid)` };
    if (row.planned !== true && row.planned !== false) return { ok: false, error: `${at}: planned must be true or false — it is the owner's choice, never guessed` };
    const text = (key: string): string | null => (typeof row[key] === "string" ? (row[key] as string).trim() : "") || null;
    const time = text("time");
    if (time && !HH_MM.test(time)) return { ok: false, error: `${at}: time must be written 14:30, or left out` };
    const reason = text("reason");
    if (row.planned === false && (!reason || reason.length < 10)) return { ok: false, error: `${at}: an unplanned visit needs a reason of 10 characters or more` };
    const key = `${date}|${customerId}`;
    if (seen.has(key)) return { ok: false, error: `${at}: the same customer twice on ${date} — one visit a customer a day` };
    seen.add(key);
    visits.push({ date, customerId, planned: row.planned, time, comment: text("comment"), reason: row.planned ? null : reason, sheetName: text("sheetName") });
  }
  return { ok: true, visits };
}

/** The hiring-pack facts (written to `employees` by saveHiringPackEmployeeFacts) this job may set. Never pay, hire date, title or line. */
export const HIRING_FACT_KEYS = ["fullName", "nameAr", "nationalId", "socialInsuranceNumber", "birthDate", "mobileNumber", "workEmail", "residenceAddress"] as const;
/** The hiring profile (employee_hiring_profile) fields this job may set. Never the contract's own terms. */
export const HIRING_PROFILE_KEYS = ["nationality", "qualification", "birthPlace", "jobTitleAr", "occupationCode", "insuranceOffice", "addressBuilding", "addressDistrict", "addressStreet", "addressMarkaz", "addressGovernorate"] as const;
/** The Employee Master fields read off a joiner's papers: birthplace, education, the labour registration certificate. */
export const HIRING_MASTER_KEYS = ["birthPlace", "qualification", "universityName", "collegeMajor", "seniorYear", "kaabElamaalNumber", "kaabElamaalIssuer", "kaabElamaalIssueDate"] as const;

export type HiringFactsBody = {
  facts: Partial<Record<(typeof HIRING_FACT_KEYS)[number], string | null>>;
  profile: Partial<Record<(typeof HIRING_PROFILE_KEYS)[number], string | null>>;
  master: Partial<Record<(typeof HIRING_MASTER_KEYS)[number], string | null>>;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The hiring-facts body, checked before anything is read. A key outside its section's list is refused,
 * never ignored: a typo would otherwise run as a save that changed nothing, and a pay or contract-term
 * key here is somebody reaching past what this job is for.
 */
export function parseHiringFactsBody(raw: unknown): { ok: true; body: HiringFactsBody } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "the body must be a JSON object" };
  const sections = { facts: HIRING_FACT_KEYS, master: HIRING_MASTER_KEYS, profile: HIRING_PROFILE_KEYS } as const;
  const body: HiringFactsBody = { facts: {}, master: {}, profile: {} };
  let count = 0;
  for (const [section, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!(section in sections)) return { ok: false, error: `"${section}" is not a section; the body takes facts, profile and master` };
    if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, error: `${section} must be an object of fields` };
    const allowed = sections[section as keyof typeof sections] as readonly string[];
    for (const [key, field] of Object.entries(value as Record<string, unknown>)) {
      if (!allowed.includes(key)) return { ok: false, error: `${section}.${key} is not a field this job sets; ${section} takes ${allowed.join(", ")}` };
      if (field !== null && typeof field !== "string") return { ok: false, error: `${section}.${key} must be text or null` };
      const text = typeof field === "string" ? field.trim() : null;
      if (text !== null && /date$/i.test(key) && !ISO_DATE.test(text)) return { ok: false, error: `${section}.${key} must be a date like 2026-06-29, got "${text}"` };
      (body[section as keyof HiringFactsBody] as Record<string, string | null>)[key] = text === "" ? null : text;
      count += 1;
    }
  }
  if (count === 0) return { ok: false, error: "the body names no field to save" };
  return { ok: true, body };
}

export type OwnerOpsParse = { ok: true; plan: OwnerOpsPlan } | { ok: false; error: string };

export const OWNER_OPS_USAGE = `owner-ops — the owner's desk jobs, run from the app's own code against the database in .env.local.

A DRY RUN BY DEFAULT: the job runs fully through the app's own checks, every write it would make is
listed and none is sent. Only --apply writes. Every run ends with a proof read.

  link-doctor  --body <file.json>
      Link a doctor's pharmacies to an employee (the Super Admin desk entry). The file is the exact
      body of POST /api/marketing-requests/validation, onBehalfOfHrId included
      (docs/owner-operations-recipes.md).
  merge-venues --survivor <pharmacy id> --loser <pharmacy id> --reason "<why they are one shop>" [--employee <hr id>]
      Fold a duplicate pharmacy copy into the one that stays. One copy per run.
  merge-customers --survivor <customer id> --retired <customer id> --reason "<why they are one customer>"
      Fold a customer saved twice into the one that stays (the Customer Database's "Merge duplicate
      customers"). Same line, kind and area only; the database refuses anything else. One pair per run.
  finish-crm-proof --customers <MKT-HCP code,code,...>
      Validate customers whose doctor is validated in Phoenix CRM, with his photo, through their owner's
      own save, whatever their pharmacies are (the hourly pass does the same by itself).
  remove-customer-pharmacy --customer <customer id> --pharmacy <pharmacy id> --reason "<why it comes off>"
      Switch off one pharmacy on one customer (the Customer Check page's "Remove"), e.g. the second
      copy of a pharmacy the customer already holds. Switched off, never deleted.
  rename-marketing-customer --customer <customer id> --name "<the whole new name>"
      Correct the name of one customer on the marketing request form (the Customer Check page's name
      edit); the speciality and phone stay. The rep's own list is rename-crm-customer.
  pin-pharmacy --pharmacy <pharmacy id> --lat <latitude> --lng <longitude> [--employee <hr id>]
      Put a map pin on a saved pharmacy that has none (evidence stays pending: no shop photo).
  load-crm-list --seat <seat id> --body <file.json>
      Put customers on a rep's Phoenix CRM list as "to validate" (and hours on ones already waiting),
      through the SFE's own list-template upload. The rep validates each at the door.
  seat-in-building --seat <seat id> --building <building id> --customers <id,id,...> --reason "<why>"
      Seat customers still waiting to be validated (no place yet, hours set) in an approved building
      that has a timetable, at the building's point. The board then validates only the ones it names.
  add-camera-boards --building <building id> --items <camera item id,id,...>
      Put boards a rep sent from the Phoenix Camera on that building's own timetable, as its next
      photos (five in all). The items stay waiting in Camera reviews.
  confirm-seated --building <building id> --customers <id,id,...>
      Validate customers seated in the building whom its timetable did not, on the owner's own word:
      Place checks' "Approve" on each seat. No comment reaches the rep.
  close-camera-items --items <camera item id,id,...> --reason "<why>"
      Take waiting items out of Camera reviews (its own "Reject"): nothing is recorded from them, the
      photo and the reason stay in the archive, and the rep is told nothing.
  tablet-agents
      List every Phoenix Position install that has said hello — which tablet each is bound to, when it
      last reported, and how many fixes it has sent. Reads only; --apply is meaningless here.
  start-tablet-agent --tablet <tablet number>
      Tell a tablet that already carries the position agent to start it now. Nobody can open it — it
      has no icon and no screen — and Android never lets an app that has never run receive anything,
      so until something starts it once the tablet says nothing to Phoenix. Refused when that tablet
      has not got the app.
  bind-tablet-agent --install <install id> --tablet <tablet number>
      Say which tablet an install belongs to (e.g. PHX-TAB-0008). The positions it sent before anybody
      knew whose they were are stamped with that tablet too. One live install per tablet.
  revoke-tablet-agent --install <install id> --reason "<why it comes out of service>"
      Take an install out of service: refused from its next call, and the tablet is free to re-bind.
  match-app-version --app <app number>
      Put an app's Headwind version row level with the APK it points at, reading the real
      versionCode/versionName out of the file itself. The tablet server refreshes these files on its
      own now, and a row that disagrees with its file makes every tablet re-download it hourly for
      ever. Reads the file by byte range — never the whole 80 MB.
  lock-rep-tablets
      Put the rep tablets' lock set on ALL THREE rep sets of rules (Android enforces them itself):
      no factory reset, no safe boot, no developer mode, no second user, location cannot be turned
      off, nothing can be uninstalled, Wi-Fi cannot be turned off, no aeroplane mode, no mobile
      network settings, no network reset, no side-loading, and Settings > Apps cannot force-stop or
      clear an app. It never sets no_install_apps (Android applies that to the device owner too, so
      nothing would ever install again) or no_config_wifi (the rep could not join a network). The
      mobile-data switch itself cannot be held by any Android lock.
  sync-insurance-master
      Fill the Employee Master from the medical insurance register: the Libano-Suisse card number
      (a blank one, or one from before this policy), and national ID, birth date, gender and mobile
      ONLY where the Employee Master is blank. A value that differs on both sides is listed, never
      written; Card Received (Yes-No) and every amount are never touched.
  end-insurance-cover --employee <HR id[,HR id…]>
      End the medical insurance cover of each named employee exactly as the Add/Remove screen would:
      only someone that screen lists to REMOVE, on the day and with the reason it gives (the last
      covered day for a leaver; the first day of cover, voided, for someone gone before it began).
      Their family on the policy ends the same day. Anyone the screen does not list is refused.
  reinstate-insurance-cover --employee <HR id[,HR id…]>
      Put each named employee's ended cover back, exactly as the register's "Put back" does: their
      row reopens and the family that end took with them comes back. Used when cover was ended in
      Phoenix before Libano-Suisse was sent the deletion, so the person is back on To remove for the
      Send. Someone with no ended row on the policy in force is refused and nothing is changed.
  reject-expense --claim <claim number> --reason "<what the employee reads>"
      Reject one outstation expense claim exactly as Expense Approvals' Reject does: the same press,
      the claim's own version, the in-payroll lock and the employee's notice (in-app, Telegram, push;
      never email). The reason is what the employee reads on the claim. One claim per run.
  approve-rejected-expense --claim <claim number> --reason "<the note kept on the claim>"
      Approve IN FULL one claim the owner had rejected, exactly as its History row's Approve does: the
      same press, the claim's own version, and the payout month's own payroll run (refused once that
      run's second part is confirmed or published). Only on his own order, for the claims it names.
      A claim that is not rejected is refused. Nobody is notified. One claim per run.
  remove-pushed-day --employee <HR id[,HR id…]> --date <YYYY-MM-DD>
      Take back a day deducted BY HAND on Daily Deductions (its "Deduct a day by hand" panel) for each
      named employee: the row is retired, never deleted, so it leaves the Deductions screen and the
      employee's own Deductions page. Refused for a row that is Approved for Payroll, already pushed to
      the employee from the Deductions screen, or locked in a published month — those are undone on the
      Deductions screen first. It tells nobody.
  payroll-deduction --month <YYYY-MM> --employee <HR id> --amount <EGP> --reason "<why>"
      Type one employee's figure on the payroll run's Part 2 step "Any more deductions?" exactly as
      the grid's Save does (saveStep): the amount is her WHOLE figure on that step, with its reason.
      Refused when the step already shows another figure for her (from the Deductions module or
      typed), when the step is closed, or when she is not on it. The step goes back to "to confirm";
      nothing is confirmed, nobody is told. One employee a run.

  file-hiring-documents --employee <HR id> --body <file.json>
      File an employee's hiring papers against her checklist exactly as Hiring Documents' Scan &
      Upload does: {"documents":[{"document":"<checklist name or id>","files":["<path>",...],
      "mode":"scan"|"upload","add":false}]}. "scan" makes one polished A4 PDF per paper, in colour.
      A paper that already has a file on record is refused unless "add" is true.
  hiring-facts --employee <HR id> --body <file.json>
      Save the facts read off an employee's papers through the hiring pack's own saves:
      {"facts":{...},"profile":{...},"master":{...}} — only the fields named, everything else kept
      as it is on record. facts: ${HIRING_FACT_KEYS.join(", ")}. profile: ${HIRING_PROFILE_KEYS.join(", ")}.
      master (Employee Master): ${HIRING_MASTER_KEYS.join(", ")}.
  enter-missed-visits --seat <seat id> --body <file.json>
      Enter visits a rep made but did not record (his paper sheet) exactly as the Super Admin's
      "Enter a missed record" panel does: {"visits":[{"date":"2026-11-14","customerId":"<id>",
      "planned":true,"time":"10:30","comment":"...","sheetName":"<as the sheet wrote it>"}]}. Single
      visits only, no location (marked "Entered by the Super Admin"). "planned" is required; an
      unplanned one needs "reason" and goes to the manager's approval. A day the rep already
      recorded that customer is refused, and a re-run enters nothing twice.
  restore-crm-validation --review <validation review id> [--name "<the customer's corrected name>"]
      Approve a rejected place after all, exactly as Place checks' "Approve it after all" does
      (restoreValidation): the place comes back, a dropped customer is put back on the list and he is
      validated in the rep's name. With --name the customer is then renamed through the Super Admin's
      own name edit (editCustomerName), so the list keeps the old and the new name. No note is sent.
  approve-crm-validation --review <validation review id>
      Place checks' "Approve" on a validation still WAITING for the Super Admin (decideValidationReview):
      the customer is validated in the rep's name, or waits for his building if it is still being
      checked. A rejected review is refused here; that is restore-crm-validation. No note is sent.
  reject-crm-validation --review <validation review id> --reason <refusal reason key>
      Place checks' "Reject" on a validation still WAITING for the Super Admin (decideValidationReview): the
      place is retired and the customer goes back to To validate. The rep reads the reason's own sentence
      about the photo. The keys are VALIDATION_REFUSAL_REASONS. An approved review is refused here. No note is sent.
  approve-offplan-visit --visit <off-plan visit id>
      The Team tab's "Approve" on an off-plan visit, pressed as the Administrator (decideUnplannedVisit) at the
      step it waits at: the manager's step sends it to SFE, SFE's step makes it count. One step per run, so a
      visit waiting for the manager takes two runs. The rep is told as his press tells him.
  approve-crm-building --building <building id>
      Place checks' "Approve" on a polyclinic, hospital or centre (decideSharedPlace): the building is
      approved and every customer already approved behind it is released. No note is sent.
  crm-building-no-timetable --building <building id>
      The Super Admin's "This building has no timetable" (setSharedPlaceNoTimetable): a screen marker on
      the building's row and its trail row. It validates nobody; a customer seated there is still held
      for his own Approve, the exception. A rejected building is refused. No note is sent.
  support-reply --ticket <PS-1008 or 1008> --text-file <file holding the reply, UTF-8>
      The owner's reply on a Phoenix Support ticket handed to him (replyToSupportTicket, the desk's Send),
      under his own name. Only on his word for that exact text. The dry run reads the ticket and prints the
      text and NEVER calls the sender: nothing fences a Telegram send. --apply needs the bot's key, which
      only Railway production holds: run it with railway run.
  crm-same-customer --waiting <customer id> --source <customer id>
      The Super Admin's "Same customer" on the "Same customer, other line" card (answerLineLookalike):
      the waiting row on one line is validated from the photographed place another line's rep already
      validated for the same doctor. When both are already validated it is "Same customer — join them":
      their two places become one point, and each rep keeps the doctor. Every guard of the card is asked
      again on the area as it stands; a pair he once answered "Not the same" is refused. One pair a run.
      No note is sent.
  approve-crm-full-name --customer <customer id>
      The Super Admin's "Approve" on a held full name (decideHeldFullName): a doctor whose three names
      matched the board's reading under 60% keeps his old name until this, then takes the held one as the
      rep wrote it. A customer with no name held is refused. One customer a run; never a corrected
      spelling, which stays on the "PM full names to check" screen, and never a refusal, which is the
      job below. No note is sent.
  refuse-crm-full-name --customer <customer id>
      The Super Admin's "Refuse" on a held full name (the same decideHeldFullName): the doctor keeps
      the name he has and the held one is dropped. A customer with no name held is refused. One
      customer a run. No note is sent.
  rename-crm-customer --customer <customer id> --name "<the whole new name>"
      The Super Admin's own name edit on Place checks (editCustomerName), with no decision attached:
      the list keeps the old and the new name. A PM doctor's name must pass the rep's own name rule
      (no title, no place word); a second customer of the same name on the list is refused. A dropped
      customer and one with a full name still held are refused. One customer a run. No note is sent.
  move-crm-place --customer <customer id> --lat <latitude> --lng <longitude> --reason "<why, 10 to 500 characters>"
      The place-move screen's own move to coordinates from a map (movePlace): the customer's one active
      place goes to the point, its address, brick and area are read again from it, every visit to him is
      measured again, and the list keeps the point before and after. A customer with no active place, or
      more than one, is refused, and so is one seated in a building. No note is sent.
  remove-crm-pharmacy --link <pharmacy link id>
      The Super Admin's own "Remove" on a pharmacy linked to a PM doctor in Phoenix CRM (the potential
      section's administerCustomerPotential, action remove_pharmacy): the link is stamped removed, never
      deleted, and the doctor's room for a pharmacy comes back. The proof opens the doctor's pharmacy
      picker as the rep who holds the seat. A test link is refused. One link a run. No note is sent.
  crm-photo-watch --customer <customer id> --photo <the rep's own place photo path>
      The Super Admin's "Validate with my photo", step 1 (armAdminPhotoValidation): the photo is a place
      photo the territory's own rep took in the app (a refused capture leaves it in storage), and the
      watch opens for 30 minutes. The rep's List then shows the customer with Capture location; nothing
      is validated until her live reading arrives and crm-photo-apply is run. No note is sent.
  crm-photo-apply --customer <customer id>
      Step 3 (applyAdminPhotoValidation): validates the customer on the watched photo and the rep's own
      live reading, in the rep's name. Refused while no reading has arrived. One customer a run.
  replace-venue-codes --pharmacy <direct-order venue id> --codes "<DIST>:<customer code>[,<DIST>:<customer code>...]"
      Replace a Direct Orders venue's WHOLE set of distributor codes, exactly as the pharmacy registry's
      code edit does (replaceDirectOrderPharmacyCodes): the list given is what the venue holds after, so a
      code left out comes off. The distributor is its short code (EG, PS, IS-S); the customer code is kept
      as written, leading zeros included. Verification is not touched. One venue a run.
      The database lets ONE venue hold a code: a code a dead copy still holds is refused before anything
      is written; free it first with --codes none on that copy (allowed on a switched-off venue only).
  enter-request-visits [--request <review request id>] [--employee <HR id>]
      LISTS what an ACCEPTED calendar review request's words find on the person's own Phoenix CRM list
      that day (previewNamedVisits), each customer with his key, whether he was on that day's plan and
      whether he can still be entered; a name that is nobody or two people is listed apart. Every accepted
      whole-day request when neither flag is given. It enters NOTHING (owner, 5 Dec 2026: "there must be
      confirmation first").
  enter-request-visits --request <review request id> --customers <key,key,...> [--apply]
      Enters ONLY the customers the owner ticked, by the keys the list printed, exactly as the Dispute
      Center's "Enter the ticked visits" does (enterTickedNamedVisits): a planned visit, "Entered by the
      Super Admin"; a key the request's words no longer find is refused and nothing is entered.
      Nobody is told. A re-run enters nothing twice.

  change-manager --hr-id <employee's HR id> --manager <new manager's HR id>
      Move one employee to report to another manager ("move X to report to Y"), through the app's own
      bulkUpdateEmployees, which changes manager_hr_id and nothing else. First the checks the Employee
      Master's save runs on a manager change: the manager exists, is active and on the organogram, and
      is not the employee. The write is logged in employee_change_log under the owner. Leave and excuse
      requests still waiting on the OLD manager are listed and left where they are. One employee a run.

  record-resignation --hr-id <employee's HR id> --date <last working day, YYYY-MM-DD>
      Record one resignation as Employee Master's Resign does (resignEmployeeAndOpenVacancy): the person is
      resigned and off payroll, the seat falls vacant the day after, its vacancy opens, and the login closes
      once the day has passed. It stays SUBMITTED: review, approve and complete are the owner's own presses on
      the Resignations screen. The "Resignation Submitted" notice is not sent. One employee a run.

  part-time --hr-id <employee's HR id> --half pm | am | full
      "X is part time, PM only". Writes contract_type and work_half together, and nothing else, through the
      app's own setEmployeeWorkHalf: pm or am = part time, that half of the day; full = back to full time, the
      whole day. Logged in employee_change_log under the owner. Deductions already raised for the half the
      contract leaves out are listed and left where they are. One employee a run.

  make-film --body <film.json>
      Order a narrated film of Phoenix ("make the film in Egyptian Arabic") through the ChatGPT tool's own
      phoenix_make_film: the same script shape, the same page checks, one waiting row. The film server makes
      it as the owner, with every name and number on the pages swapped for made-up ones. Nothing is sent.
  film-file [--out <file.mp4>]
      Where the owner's newest film stands (phoenix_film_status), and with --out the finished MP4 saved to a
      new file on this computer. A read: --apply changes nothing.

  --apply      write for real (refused from a tree behind origin/main)
  --employee   whose draft workspace the proof read opens; by default every employee holding a
               doctor linked to the pharmacy

Run:
  node --env-file-if-exists=.env.local --experimental-strip-types --experimental-specifier-resolution=node \\
    --import ./tests/register-alias-loader.mjs scripts/owner-ops.ts <job> <flags>`;

function flagName(token: string): string {
  return token.split("=")[0] ?? token;
}

export function parseOwnerOpsArgs(argv: readonly string[]): OwnerOpsParse {
  const [jobToken, ...rest] = argv;
  if (!jobToken || jobToken.startsWith("-")) {
    return { ok: false, error: `name the job first: ${OWNER_OPS_JOBS.join(", ")}` };
  }
  if (!(OWNER_OPS_JOBS as readonly string[]).includes(jobToken)) {
    return { ok: false, error: `"${jobToken}" is not a job this runner knows; it knows ${OWNER_OPS_JOBS.join(", ")}` };
  }
  const job = jobToken as OwnerOpsJob;
  const allowed = VALUE_FLAGS_BY_JOB[job];

  let apply = false;
  const values = new Map<string, string>();
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index]!;
    const name = flagName(token);
    if (name === "--apply") {
      if (token !== "--apply") return { ok: false, error: "--apply takes no value; write it on its own" };
      apply = true;
      continue;
    }
    if (!token.startsWith("-")) {
      return { ok: false, error: `"${token}" is not a flag or a flag's value — quote a value that has spaces in it` };
    }
    if (!allowed.includes(name)) {
      return { ok: false, error: `${name} is not a flag of ${job}; it takes ${allowed.join(" ")} and --apply` };
    }
    if (values.has(name)) return { ok: false, error: `${name} is given twice` };
    let value: string | undefined;
    if (token.includes("=")) {
      value = token.slice(token.indexOf("=") + 1);
    } else {
      value = rest[index + 1];
      index += 1;
    }
    if (value === undefined || value.trim() === "" || value.startsWith("--")) {
      return { ok: false, error: `${name} needs a value` };
    }
    values.set(name, value.trim());
  }

  const need = (name: string): string | { error: string } => values.get(name) ?? { error: `${job} needs ${name}` };
  const id = (name: string): string | { error: string } => {
    const value = need(name);
    if (typeof value !== "string") return value;
    return UUID.test(value) ? value.toLowerCase() : { error: `${name} must be ${job === "merge-customers" || name === "--customer" ? "a customer" : "a pharmacy"} id (a uuid), got "${value}"` };
  };

  if (job === "rename-crm-customer") {
    const customer = need("--customer");
    if (typeof customer !== "string") return { ok: false, ...customer };
    if (!UUID.test(customer)) return { ok: false, error: `--customer must be a customer id (a uuid), got "${customer}"` };
    const name = need("--name");
    if (typeof name !== "string") return { ok: false, ...name };
    if (name.length < 3 || name.length > 120) return { ok: false, error: "--name must be 3 to 120 characters: the customer's whole name" };
    return { ok: true, plan: { job, apply, customerId: customer.toLowerCase(), name } };
  }

  if (job === "move-crm-place") {
    const customer = need("--customer");
    if (typeof customer !== "string") return { ok: false, ...customer };
    if (!UUID.test(customer)) return { ok: false, error: `--customer must be a customer id (a uuid), got "${customer}"` };
    const lat = need("--lat");
    if (typeof lat !== "string") return { ok: false, ...lat };
    const lng = need("--lng");
    if (typeof lng !== "string") return { ok: false, ...lng };
    const latitude = Number(lat);
    const longitude = Number(lng);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return { ok: false, error: `--lat and --lng must be numbers, got "${lat}" and "${lng}"` };
    const reason = need("--reason");
    if (typeof reason !== "string") return { ok: false, ...reason };
    if (reason.length < 10 || reason.length > 500) return { ok: false, error: "--reason must be 10 to 500 characters: why the place is moved" };
    return { ok: true, plan: { job, apply, customerId: customer.toLowerCase(), latitude, longitude, reason } };
  }

  if (job === "remove-crm-pharmacy") {
    const linkId = need("--link");
    if (typeof linkId !== "string") return { ok: false, ...linkId };
    if (!UUID.test(linkId)) return { ok: false, error: `--link must be a pharmacy link id from phoenix_crm_customer_pharmacy_links (a uuid), got "${linkId}"` };
    return { ok: true, plan: { job, apply, linkId: linkId.toLowerCase() } };
  }

  if (job === "approve-offplan-visit") {
    const visitId = need("--visit");
    if (typeof visitId !== "string") return { ok: false, ...visitId };
    if (!UUID.test(visitId)) return { ok: false, error: `--visit must be an off-plan visit id (a uuid), got "${visitId}"` };
    return { ok: true, plan: { job, apply, visitId: visitId.toLowerCase() } };
  }

  if (job === "approve-crm-validation") {
    const reviewId = need("--review");
    if (typeof reviewId !== "string") return { ok: false, ...reviewId };
    if (!UUID.test(reviewId)) return { ok: false, error: `--review must be a validation review id (a uuid), got "${reviewId}"` };
    return { ok: true, plan: { job, apply, reviewId: reviewId.toLowerCase() } };
  }

  if (job === "reject-crm-validation") {
    const reviewId = need("--review");
    if (typeof reviewId !== "string") return { ok: false, ...reviewId };
    if (!UUID.test(reviewId)) return { ok: false, error: `--review must be a validation review id (a uuid), got "${reviewId}"` };
    const reason = need("--reason");
    if (typeof reason !== "string") return { ok: false, ...reason };
    if (!/^[a-z]+(?:_[a-z]+)*$/.test(reason)) return { ok: false, error: `--reason must be a refusal reason's key (such as schedule_other_name), got "${reason}"` };
    return { ok: true, plan: { job, apply, reviewId: reviewId.toLowerCase(), reason } };
  }

  if (job === "approve-crm-building" || job === "crm-building-no-timetable") {
    const buildingId = need("--building");
    if (typeof buildingId !== "string") return { ok: false, ...buildingId };
    if (!UUID.test(buildingId)) return { ok: false, error: `--building must be a building id from phoenix_crm_shared_places (a uuid), got "${buildingId}"` };
    return { ok: true, plan: { job, apply, buildingId: buildingId.toLowerCase() } };
  }

  if (job === "support-reply") {
    const ticket = need("--ticket");
    if (typeof ticket !== "string") return { ok: false, ...ticket };
    const match = /^(?:PS-)?(\d{1,9})$/i.exec(ticket);
    if (!match) return { ok: false, error: `--ticket must be a Phoenix Support ticket number (PS-1008 or 1008), got "${ticket}"` };
    const textPath = need("--text-file");
    if (typeof textPath !== "string") return { ok: false, ...textPath };
    return { ok: true, plan: { job, apply, ticketNumber: Number(match[1]), textPath } };
  }

  if (job === "make-film") {
    const bodyPath = need("--body");
    if (typeof bodyPath !== "string") return { ok: false, ...bodyPath };
    return { ok: true, plan: { job, apply, bodyPath } };
  }

  if (job === "film-file") {
    const outPath = values.get("--out") ?? null;
    if (outPath !== null && !/\.mp4$/i.test(outPath)) return { ok: false, error: `--out must be an .mp4 file, got "${outPath}"` };
    return { ok: true, plan: { job, apply, outPath } };
  }

  if (job === "restore-crm-validation") {
    const reviewId = need("--review");
    if (typeof reviewId !== "string") return { ok: false, ...reviewId };
    if (!UUID.test(reviewId)) return { ok: false, error: `--review must be a validation review id (a uuid), got "${reviewId}"` };
    const name = values.get("--name") ?? null;
    if (name !== null && (name.length < 3 || name.length > 120)) return { ok: false, error: "--name must be 3 to 120 characters: the customer's whole name" };
    return { ok: true, plan: { job, apply, reviewId: reviewId.toLowerCase(), name } };
  }

  if (job === "replace-venue-codes") {
    const pharmacyId = need("--pharmacy");
    if (typeof pharmacyId !== "string") return { ok: false, ...pharmacyId };
    if (!UUID.test(pharmacyId)) return { ok: false, error: `--pharmacy must be a direct-order venue id (a uuid), got "${pharmacyId}"` };
    const list = need("--codes");
    if (typeof list !== "string") return { ok: false, ...list };
    // "none" strips every code. The runner allows it on a switched-off venue only: it frees a code a dead
    // copy still holds, which the database lets ONE venue hold (unique distributor + customer code).
    if (list.toLowerCase() === "none") return { ok: true, plan: { job, apply, pharmacyId: pharmacyId.toLowerCase(), codes: [] } };
    const codes: Array<{ distributorCode: string; customerCode: string }> = [];
    for (const raw of list.split(",").map((piece) => piece.trim()).filter(Boolean)) {
      const [distributorCode = "", customerCode = "", ...extra] = raw.split(":").map((piece) => piece.trim());
      if (extra.length > 0 || !DISTRIBUTOR_CODE.test(distributorCode) || !CUSTOMER_CODE.test(customerCode)) {
        return { ok: false, error: `--codes takes DIST:CODE pairs like PS:0001559824, got "${raw}"` };
      }
      if (codes.some((code) => code.distributorCode.toUpperCase() === distributorCode.toUpperCase())) {
        return { ok: false, error: `${distributorCode} is given twice — a venue holds one code per distributor` };
      }
      codes.push({ distributorCode, customerCode });
    }
    // An empty set would strip the venue of every code; that is never what a swap means.
    if (codes.length === 0) return { ok: false, error: "--codes names no code — give the venue's whole intended set, or none" };
    return { ok: true, plan: { job, apply, pharmacyId: pharmacyId.toLowerCase(), codes } };
  }

  if (job === "crm-same-customer") {
    const waiting = need("--waiting");
    if (typeof waiting !== "string") return { ok: false, ...waiting };
    const source = need("--source");
    if (typeof source !== "string") return { ok: false, ...source };
    if (!UUID.test(waiting)) return { ok: false, error: `--waiting must be a customer id (a uuid), got "${waiting}"` };
    if (!UUID.test(source)) return { ok: false, error: `--source must be a customer id (a uuid), got "${source}"` };
    if (waiting.toLowerCase() === source.toLowerCase()) return { ok: false, error: "--waiting and --source name the same customer" };
    return { ok: true, plan: { job, apply, waitingCustomerId: waiting.toLowerCase(), sourceCustomerId: source.toLowerCase() } };
  }

  if (job === "crm-photo-watch" || job === "crm-photo-apply") {
    const customer = need("--customer");
    if (typeof customer !== "string") return { ok: false, ...customer };
    if (!UUID.test(customer)) return { ok: false, error: `--customer must be a customer id (a uuid), got "${customer}"` };
    if (job === "crm-photo-apply") return { ok: true, plan: { job, apply, customerId: customer.toLowerCase() } };
    const photo = need("--photo");
    if (typeof photo !== "string") return { ok: false, ...photo };
    // A place photo slot path, exactly as the app issues one: <seat>/<yyyy>/<mm>/place/<uuid>.jpg.
    if (!CRM_PLACE_PHOTO_PATH.test(photo)) return { ok: false, error: `--photo must be a place photo path like SEAT-PED-REP-AB4/2026/12/place/<uuid>.jpg, got "${photo}"` };
    return { ok: true, plan: { job, apply, customerId: customer.toLowerCase(), photoPath: photo } };
  }

  if (job === "approve-crm-full-name" || job === "refuse-crm-full-name") {
    const customer = need("--customer");
    if (typeof customer !== "string") return { ok: false, ...customer };
    if (!UUID.test(customer)) return { ok: false, error: `--customer must be a customer id (a uuid), got "${customer}"` };
    return { ok: true, plan: { job, apply, customerId: customer.toLowerCase() } };
  }

  if (job === "enter-request-visits") {
    const requestId = values.get("--request") ?? null;
    if (requestId !== null && !UUID.test(requestId)) return { ok: false, error: `--request must be a review request id (a uuid), got "${requestId}"` };
    const employee = values.get("--employee") ?? null;
    if (employee !== null && !/^[A-Za-z]{1,4}-\d{1,5}$/.test(employee)) return { ok: false, error: `--employee takes one HR id like PD-0043, got "${employee}"` };
    const list = values.get("--customers") ?? null;
    let customerKeys: string[] | null = null;
    if (list !== null) {
      if (requestId === null) return { ok: false, error: "--customers needs --request: the ticks belong to one review request" };
      customerKeys = list.split(",").map((key) => key.trim().toLowerCase()).filter(Boolean);
      if (customerKeys.length === 0) return { ok: false, error: "--customers names no customer" };
      const bad = customerKeys.find((key) => !NAMED_VISIT_KEY.test(key));
      if (bad) return { ok: false, error: `--customers takes the keys the list printed (a customer id, or c:/m: and an id), got "${bad}"` };
      if (new Set(customerKeys).size !== customerKeys.length) return { ok: false, error: "--customers names a customer twice" };
    }
    if (apply && customerKeys === null) {
      return { ok: false, error: "--apply enters only the customers the owner ticked: list them first without --apply, then pass --request and --customers" };
    }
    return { ok: true, plan: { job, apply, requestId: requestId?.toLowerCase() ?? null, employeeHrId: employee?.toUpperCase() ?? null, customerKeys } };
  }

  if (job === "tablet-agents" || job === "lock-rep-tablets" || job === "sync-insurance-master") {
    return { ok: true, plan: { job, apply } };
  }

  if (job === "end-insurance-cover" || job === "reinstate-insurance-cover") {
    const raw = need("--employee");
    if (typeof raw !== "string") return { ok: false, ...raw };
    const hrIds = [...new Set(raw.split(",").map((item) => item.trim()).filter(Boolean))];
    if (hrIds.length === 0) return { ok: false, error: "--employee needs at least one HR id" };
    if (hrIds.length > 20) return { ok: false, error: "--employee takes at most 20 HR ids at once" };
    const bad = hrIds.find((hrId) => !/^[A-Za-z]{1,4}-\d{1,5}$/.test(hrId));
    if (bad) return { ok: false, error: `--employee takes HR ids like PD-0042, got "${bad}"` };
    return { ok: true, plan: { job, apply, hrIds } };
  }

  if (job === "file-hiring-documents" || job === "hiring-facts") {
    const raw = need("--employee");
    if (typeof raw !== "string") return { ok: false, ...raw };
    if (!/^[A-Za-z]{1,4}-\d{1,5}$/.test(raw)) return { ok: false, error: `--employee takes one HR id like PD-0043, got "${raw}"` };
    const bodyPath = need("--body");
    if (typeof bodyPath !== "string") return { ok: false, ...bodyPath };
    return { ok: true, plan: { job, apply, hrId: raw.toUpperCase(), bodyPath } };
  }

  if (job === "remove-pushed-day") {
    const raw = need("--employee");
    if (typeof raw !== "string") return { ok: false, ...raw };
    const hrIds = [...new Set(raw.split(",").map((item) => item.trim().toUpperCase()).filter(Boolean))];
    if (hrIds.length === 0) return { ok: false, error: "--employee needs at least one HR id" };
    if (hrIds.length > 20) return { ok: false, error: "--employee takes at most 20 HR ids at once" };
    const bad = hrIds.find((hrId) => !/^[A-Z]{1,4}-\d{1,5}$/.test(hrId));
    if (bad) return { ok: false, error: `--employee takes HR ids like PD-0042, got "${bad}"` };
    const date = need("--date");
    if (typeof date !== "string") return { ok: false, ...date };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
      return { ok: false, error: `--date is the day that was deducted, as YYYY-MM-DD, got "${date}"` };
    }
    return { ok: true, plan: { job, apply, hrIds, date } };
  }

  if (job === "payroll-deduction") {
    const month = need("--month");
    if (typeof month !== "string") return { ok: false, ...month };
    if (!/^20\d{2}-(?:0[1-9]|1[0-2])$/.test(month)) return { ok: false, error: `--month is the payroll month, as YYYY-MM, got "${month}"` };
    const raw = need("--employee");
    if (typeof raw !== "string") return { ok: false, ...raw };
    if (!/^[A-Za-z]{1,4}-\d{1,5}$/.test(raw)) return { ok: false, error: `--employee takes one HR id like PD-0043, got "${raw}"` };
    const amountText = need("--amount");
    if (typeof amountText !== "string") return { ok: false, ...amountText };
    // Pounds and piastres, written plainly: no sign, no thousands comma, no exponent. A figure with a
    // comma would otherwise be read as its first group ("1,750" as 1).
    if (!/^\d{1,6}(?:\.\d{1,2})?$/.test(amountText) || Number(amountText) <= 0) {
      return { ok: false, error: `--amount is the deduction in EGP, above zero, like 1750 or 1750.50, got "${amountText}"` };
    }
    const reason = need("--reason");
    if (typeof reason !== "string") return { ok: false, ...reason };
    if (reason.length < 3 || reason.length > 200) return { ok: false, error: "--reason must be 3 to 200 characters: it is the reason kept beside the figure" };
    return { ok: true, plan: { job, apply, month: Number(month.slice(5)), year: Number(month.slice(0, 4)), hrId: raw.toUpperCase(), amount: Number(amountText), reason } };
  }

  if (job === "change-manager") {
    const employee = need("--hr-id");
    if (typeof employee !== "string") return { ok: false, ...employee };
    if (!HR_ID.test(employee)) return { ok: false, error: `--hr-id takes one employee's HR id like A-3 or PD-0043, got "${employee}"` };
    const manager = need("--manager");
    if (typeof manager !== "string") return { ok: false, ...manager };
    if (!HR_ID.test(manager)) return { ok: false, error: `--manager takes the new manager's HR id like AA or PD-0043, got "${manager}"` };
    if (employee.toUpperCase() === manager.toUpperCase()) return { ok: false, error: "--hr-id and --manager name the same person: nobody reports to themselves" };
    return { ok: true, plan: { job, apply, hrId: employee.toUpperCase(), managerHrId: manager.toUpperCase() } };
  }

  if (job === "record-resignation") {
    const employee = need("--hr-id");
    if (typeof employee !== "string") return { ok: false, ...employee };
    if (!HR_ID.test(employee)) return { ok: false, error: `--hr-id takes one employee's HR id like PD-0043, got "${employee}"` };
    const date = need("--date");
    if (typeof date !== "string") return { ok: false, ...date };
    const parsedDate = new Date(`${date}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
      return { ok: false, error: `--date is the last working day, as YYYY-MM-DD, got "${date}"` };
    }
    return { ok: true, plan: { job, apply, hrId: employee.toUpperCase(), lastWorkingDate: date } };
  }

  if (job === "part-time") {
    const employee = need("--hr-id");
    if (typeof employee !== "string") return { ok: false, ...employee };
    if (!HR_ID.test(employee)) return { ok: false, error: `--hr-id takes one employee's HR id like A-3 or PD-0043, got "${employee}"` };
    const half = need("--half");
    if (typeof half !== "string") return { ok: false, ...half };
    const halves = { am: "am_only", full: "full_day", pm: "pm_only" } as const;
    const word = half.toLowerCase();
    if (word !== "am" && word !== "pm" && word !== "full") return { ok: false, error: `--half is pm, am or full (the half of the day the employee works), got "${half}"` };
    return { ok: true, plan: { job, apply, hrId: employee.toUpperCase(), workHalf: halves[word] } };
  }

  if (job === "reject-expense" || job === "approve-rejected-expense") {
    const raw = need("--claim");
    if (typeof raw !== "string") return { ok: false, ...raw };
    if (!/^[1-9][0-9]{0,8}$/.test(raw)) return { ok: false, error: `--claim must be the claim's number, got "${raw}"` };
    const reason = need("--reason");
    if (typeof reason !== "string") return { ok: false, ...reason };
    if (reason.length < 20 || reason.length > 500) return { ok: false, error: "--reason must be 20 to 500 characters: the employee reads it on the claim" };
    const claim = { apply, requestId: Number(raw), reason };
    return { ok: true, plan: job === "reject-expense" ? { job: "reject-expense", ...claim } : { job: "approve-rejected-expense", ...claim } };
  }

  if (job === "match-app-version") {
    const raw = need("--app");
    if (typeof raw !== "string") return { ok: false, ...raw };
    // The app's number on the tablet server, never a uuid: a non-number would read as app NaN and
    // the runner would report "no app numbered NaN" for what is really a typo here.
    if (!/^[0-9]{1,9}$/.test(raw)) return { ok: false, error: `--app must be the app's number on the tablet server, got "${raw}"` };
    return { ok: true, plan: { job, apply, applicationId: Number(raw) } };
  }

  if (job === "start-tablet-agent") {
    const tablet = need("--tablet");
    if (typeof tablet !== "string") return { ok: false, ...tablet };
    if (!TABLET_NUMBER.test(tablet)) return { ok: false, error: `--tablet must be a tablet number like PHX-TAB-0008, got "${tablet}"` };
    return { ok: true, plan: { job, apply, deviceNumber: tablet.toUpperCase() } };
  }

  if (job === "bind-tablet-agent" || job === "revoke-tablet-agent") {
    const raw = need("--install");
    if (typeof raw !== "string") return { ok: false, ...raw };
    // The same shape the app's own readInstallId accepts — a mistyped id must be refused here rather
    // than reach the database and bind nothing.
    if (!UUID.test(raw)) return { ok: false, error: `--install must be the install's id (a uuid), got "${raw}"` };
    const installId = raw.toLowerCase();
    if (job === "revoke-tablet-agent") {
      const reason = need("--reason");
      if (typeof reason !== "string") return { ok: false, ...reason };
      if (reason.length < 10 || reason.length > 200) return { ok: false, error: "--reason must be 10 to 200 characters: it is the only record of why the install came out of service" };
      return { ok: true, plan: { job, apply, installId, reason } };
    }
    const tablet = need("--tablet");
    if (typeof tablet !== "string") return { ok: false, ...tablet };
    if (!TABLET_NUMBER.test(tablet)) return { ok: false, error: `--tablet must be a tablet number like PHX-TAB-0008, got "${tablet}"` };
    return { ok: true, plan: { job, apply, installId, deviceNumber: tablet.toUpperCase() } };
  }

  if (job === "link-doctor") {
    const bodyPath = need("--body");
    if (typeof bodyPath !== "string") return { ok: false, ...bodyPath };
    return { ok: true, plan: { job, apply, bodyPath } };
  }

  if (job === "load-crm-list") {
    const bodyPath = need("--body");
    if (typeof bodyPath !== "string") return { ok: false, ...bodyPath };
    const seatId = need("--seat");
    if (typeof seatId !== "string") return { ok: false, ...seatId };
    if (!/^SEAT-[A-Z0-9-]+$/i.test(seatId)) return { ok: false, error: `--seat must be a territory seat id like SEAT-PED-REP-D12, got "${seatId}"` };
    return { ok: true, plan: { job, apply, seatId: seatId.toUpperCase(), bodyPath } };
  }

  if (job === "enter-missed-visits") {
    const seatId = need("--seat");
    if (typeof seatId !== "string") return { ok: false, ...seatId };
    if (!/^SEAT-[A-Z0-9-]+$/i.test(seatId)) return { ok: false, error: `--seat must be a territory seat id like SEAT-PED-REP-AB1, got "${seatId}"` };
    const bodyPath = need("--body");
    if (typeof bodyPath !== "string") return { ok: false, ...bodyPath };
    return { ok: true, plan: { job, apply, seatId: seatId.toUpperCase(), bodyPath } };
  }

  if (job === "add-camera-boards" || job === "confirm-seated" || job === "close-camera-items") {
    const listed = (flag: "--customers" | "--items", max: number): string[] | { error: string } => {
      const list = need(flag);
      if (typeof list !== "string") return list;
      const ids = list.split(",").map((part) => part.trim().toLowerCase()).filter(Boolean);
      if (ids.length === 0) return { error: `${flag} names nothing` };
      const bad = ids.find((part) => !UUID.test(part));
      if (bad) return { error: `${flag} takes ids (uuids) separated by commas, got "${bad}"` };
      if (new Set(ids).size !== ids.length) return { error: `${flag} names one twice` };
      if (ids.length > max) return { error: `${flag} names more than ${max}` };
      return ids;
    };
    if (job === "close-camera-items") {
      const itemIds = listed("--items", SEAT_IN_BUILDING_MAX_CUSTOMERS);
      if (!Array.isArray(itemIds)) return { ok: false, ...itemIds };
      const reason = need("--reason");
      if (typeof reason !== "string") return { ok: false, ...reason };
      if (reason.length < 10 || reason.length > 500) return { ok: false, error: "--reason must be 10 to 500 characters: it is the archive's only record of why" };
      return { ok: true, plan: { job, apply, itemIds, reason } };
    }
    const buildingId = need("--building");
    if (typeof buildingId !== "string") return { ok: false, ...buildingId };
    if (!UUID.test(buildingId)) return { ok: false, error: `--building must be the building's id (a uuid), got "${buildingId}"` };
    if (job === "add-camera-boards") {
      const itemIds = listed("--items", 4);
      if (!Array.isArray(itemIds)) return { ok: false, ...itemIds };
      return { ok: true, plan: { job, apply, buildingId: buildingId.toLowerCase(), itemIds } };
    }
    const customerIds = listed("--customers", SEAT_IN_BUILDING_MAX_CUSTOMERS);
    if (!Array.isArray(customerIds)) return { ok: false, ...customerIds };
    return { ok: true, plan: { job, apply, buildingId: buildingId.toLowerCase(), customerIds } };
  }

  if (job === "seat-in-building") {
    const seatId = need("--seat");
    if (typeof seatId !== "string") return { ok: false, ...seatId };
    if (!/^SEAT-[A-Z0-9-]+$/i.test(seatId)) return { ok: false, error: `--seat must be a territory seat id like SEAT-PED-REP-D12, got "${seatId}"` };
    const buildingId = need("--building");
    if (typeof buildingId !== "string") return { ok: false, ...buildingId };
    if (!UUID.test(buildingId)) return { ok: false, error: `--building must be the building's id (a uuid), got "${buildingId}"` };
    const list = need("--customers");
    if (typeof list !== "string") return { ok: false, ...list };
    const customerIds = list.split(",").map((part) => part.trim()).filter(Boolean);
    if (customerIds.length === 0) return { ok: false, error: "--customers names no customer" };
    const bad = customerIds.find((part) => !UUID.test(part));
    if (bad) return { ok: false, error: `--customers takes customer ids (uuids) separated by commas, got "${bad}"` };
    const unique = [...new Set(customerIds.map((part) => part.toLowerCase()))];
    if (unique.length !== customerIds.length) return { ok: false, error: "--customers names a customer twice" };
    if (unique.length > SEAT_IN_BUILDING_MAX_CUSTOMERS) return { ok: false, error: `--customers names more than ${SEAT_IN_BUILDING_MAX_CUSTOMERS} customers` };
    const reason = need("--reason");
    if (typeof reason !== "string") return { ok: false, ...reason };
    if (reason.length < 10 || reason.length > 500) return { ok: false, error: "--reason must be 10 to 500 characters" };
    return { ok: true, plan: { job, apply, seatId: seatId.toUpperCase(), buildingId: buildingId.toLowerCase(), customerIds: unique, reason } };
  }

  if (job === "remove-customer-pharmacy") {
    const customerId = id("--customer");
    if (typeof customerId !== "string") return { ok: false, ...customerId };
    const pharmacyId = id("--pharmacy");
    if (typeof pharmacyId !== "string") return { ok: false, ...pharmacyId };
    const reason = need("--reason");
    if (typeof reason !== "string") return { ok: false, ...reason };
    if (reason.length < 10 || reason.length > 500) return { ok: false, error: "--reason must be 10 to 500 characters: it is the only record of why the pharmacy came off" };
    return { ok: true, plan: { job, apply, customerId, pharmacyId, reason } };
  }

  if (job === "rename-marketing-customer") {
    const customerId = id("--customer");
    if (typeof customerId !== "string") return { ok: false, ...customerId };
    const name = need("--name");
    if (typeof name !== "string") return { ok: false, ...name };
    if (name.length < 3 || name.length > 120) return { ok: false, error: "--name must be 3 to 120 characters: the customer's whole name" };
    return { ok: true, plan: { job, apply, customerId, name } };
  }

  if (job === "finish-crm-proof") {
    const given = need("--customers");
    if (typeof given !== "string") return { ok: false, ...given };
    const customerCodes = [...new Set(given.split(",").map((code) => code.trim().toUpperCase()).filter(Boolean))];
    const wrong = customerCodes.find((code) => !/^MKT-HCP-\d{8}-[0-9A-F]{8}$/.test(code));
    if (customerCodes.length === 0 || wrong) return { ok: false, error: `--customers must be customer codes like MKT-HCP-20261215-6030BE51, got "${wrong ?? given}"` };
    return { ok: true, plan: { job, apply, customerCodes } };
  }

  if (job === "merge-customers") {
    const survivorId = id("--survivor");
    if (typeof survivorId !== "string") return { ok: false, ...survivorId };
    const retiredId = id("--retired");
    if (typeof retiredId !== "string") return { ok: false, ...retiredId };
    if (survivorId === retiredId) return { ok: false, error: "--survivor and --retired are the same customer" };
    const reason = need("--reason");
    if (typeof reason !== "string") return { ok: false, ...reason };
    if (reason.length < 10 || reason.length > 500) return { ok: false, error: "--reason must be 10 to 500 characters: it is the only record of why two rows were judged one customer" };
    return { ok: true, plan: { job, apply, survivorId, retiredId, reason } };
  }

  if (job === "merge-venues") {
    const survivorId = id("--survivor");
    if (typeof survivorId !== "string") return { ok: false, ...survivorId };
    const loserId = id("--loser");
    if (typeof loserId !== "string") return { ok: false, ...loserId };
    if (survivorId === loserId) return { ok: false, error: "--survivor and --loser are the same pharmacy" };
    const reason = need("--reason");
    if (typeof reason !== "string") return { ok: false, ...reason };
    return { ok: true, plan: { job, apply, survivorId, loserId, reason, employeeHrId: values.get("--employee") ?? null } };
  }

  const pharmacyId = id("--pharmacy");
  if (typeof pharmacyId !== "string") return { ok: false, ...pharmacyId };
  const coordinate = (name: string, [low, high]: readonly [number, number]): number | { error: string } => {
    const raw = need(name);
    if (typeof raw !== "string") return raw;
    const value = Number(raw);
    if (!Number.isFinite(value)) return { error: `${name} must be a number, got "${raw}"` };
    if (value < low || value > high) {
      return { error: `${name} ${value} is outside Egypt (${low} to ${high}) — are latitude and longitude swapped?` };
    }
    return value;
  };
  const latitude = coordinate("--lat", EGYPT_LATITUDE_RANGE);
  if (typeof latitude !== "number") return { ok: false, ...latitude };
  const longitude = coordinate("--lng", EGYPT_LONGITUDE_RANGE);
  if (typeof longitude !== "number") return { ok: false, ...longitude };
  return { ok: true, plan: { job, apply, pharmacyId, latitude, longitude, employeeHrId: values.get("--employee") ?? null } };
}
