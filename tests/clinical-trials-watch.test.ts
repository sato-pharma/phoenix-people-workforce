import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { JOBS } from "../scripts/cronjob-sync.mjs";
import { permissionMatrix, type PhoenixRole } from "../src/lib/auth/permissions.ts";
import { carriesTerm, diseaseQuery, findTrialsForWatch, ingredientQuery, readStudy, readTrialsById } from "../src/lib/clinical-trials/registry-api.ts";
import { buildBoard, filterQuery, ownedWatchIds, phaseLabel, readFilters, readTerms, readWatchInput, trialDateLabel, TRIALS_PER_PAGE } from "../src/lib/clinical-trials/rules.ts";
import { refreshClinicalTrials, trialUpsertRow } from "../src/lib/clinical-trials/service.ts";
import type { RegistryTrial, StoredTrial, TrialWatch } from "../src/lib/clinical-trials/types.ts";
import { resolveEmployeePortalNavVisibility } from "../src/lib/employee-portal/navigation.ts";
import { INTEGRATIONS } from "../src/lib/integrations/registry.ts";
import { findJobSchedule } from "../src/lib/observability/job-schedule.ts";
import { findAccessRegistryEntry } from "../src/lib/security/access-registry.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type StandIn } from "./support/postgrest-stand-in.ts";

// Clinical Trials (owner, 2026-12-22). Every registry answer here comes from a fake fetch: no network, no database.

const TODAY = "2026-12-22";

function study(input: { id: string; title?: string; status?: string; conditions?: string[]; drugs?: string[]; mesh?: string[]; sponsorClass?: string; countries?: string[] }) {
  return {
    derivedSection: { conditionBrowseModule: { meshes: (input.mesh ?? []).map((term) => ({ term })) } },
    protocolSection: {
      armsInterventionsModule: { interventions: (input.drugs ?? ["Drug X"]).map((name) => ({ name })) },
      conditionsModule: { conditions: input.conditions ?? [] },
      contactsLocationsModule: { locations: (input.countries ?? []).map((country) => ({ country })) },
      designModule: { phases: ["PHASE2", "PHASE3"], studyType: "INTERVENTIONAL" },
      identificationModule: { briefTitle: input.title ?? "A trial", nctId: input.id },
      sponsorCollaboratorsModule: { leadSponsor: { class: input.sponsorClass ?? "INDUSTRY", name: "Sponsor" } },
      statusModule: { lastUpdatePostDateStruct: { date: "2026-12-01" }, overallStatus: input.status ?? "RECRUITING", startDateStruct: { date: "2026-05" }, studyFirstPostDateStruct: { date: "2026-12-10" } },
    },
  };
}

function answering(answer: (url: URL) => { status?: number; body: unknown }): { fetchImpl: typeof fetch; asked: URL[] } {
  const asked: URL[] = [];
  const fetchImpl = (async (input: unknown) => {
    const url = new URL(String(input));
    asked.push(url);
    const { body, status } = answer(url);
    return new Response(JSON.stringify(body), { status: status ?? 200 });
  }) as typeof fetch;
  return { asked, fetchImpl };
}

function trial(change: Partial<StoredTrial> = {}): StoredTrial {
  const base = readStudy(study({ id: "NCT00000001" }))!.trial;
  return { ...base, matches: [{ kind: "disease", watchId: "a" }], previousStatus: null, statusChangedAt: null, ...change };
}

function watch(id: string, change: Partial<TrialWatch> = {}): TrialWatch {
  return { active: true, childrenOnly: false, diseaseTerms: ["epilepsy"], id, ingredientTerms: [], lastCheckedAt: null, lastError: null, line: null, productCodes: [], productName: id.toUpperCase(), ...change };
}

export async function runClinicalTrialsReaderTests() {
  // The registry reads "Parkinson disease" as "PD" and answers with PD-1 cancer trials: those are dropped here.
  const { asked, fetchImpl } = answering((url) => {
    const term = url.searchParams.get("query.term") ?? "";
    if (term.includes("InterventionName")) {
      return { body: { studies: [study({ conditions: ["Parkinson's Disease"], drugs: ["Rasagiline 1 mg"], id: "NCT00000003" })] } };
    }
    if (!url.searchParams.get("pageToken")) {
      return { body: { nextPageToken: "two", studies: [study({ conditions: ["Lung Cancer"], id: "NCT00000001", mesh: ["Parkinson Disease"], title: "PD-1 antibody" }), study({ conditions: ["Parkinson's Disease"], id: "NCT00000002" })] } };
    }
    return { body: { studies: [study({ conditions: ["Parkinson Disease"], drugs: ["Rasagiline"], id: "NCT00000003" })] } };
  });
  const found = await findTrialsForWatch({ childrenOnly: false, diseaseTerms: ["parkinson disease"], ingredientTerms: ["rasagiline"] }, TODAY, fetchImpl);
  assert.deepEqual([...found.keys()].sort(), ["NCT00000002", "NCT00000003"], "a trial is kept only when its own disease or drug carries our words");
  assert.equal(found.get("NCT00000003")?.kind, "ingredient", "the same ingredient wins over the same disease");
  assert.equal(asked.filter((url) => url.searchParams.get("pageToken") === "two").length, 1, "the second page is read");
  for (const url of asked) assert.equal(url.origin + url.pathname, "https://clinicaltrials.gov/api/v2/studies");

  const broken = answering(() => ({ body: { error: "changed" } }));
  await assert.rejects(findTrialsForWatch(watch("a"), TODAY, broken.fetchImpl), /no list of trials/, "a changed answer is never read as no trials");
  const down = answering(() => ({ body: {}, status: 503 }));
  await assert.rejects(findTrialsForWatch(watch("a"), TODAY, down.fetchImpl), /503/);
  const endless = answering(() => ({ body: { nextPageToken: "again", studies: [] } }));
  await assert.rejects(findTrialsForWatch(watch("a"), TODAY, endless.fetchImpl), /narrower/, "words that are too broad are refused, never cut short");

  const byId = answering(() => ({ body: { studies: [study({ id: "NCT00000009", status: "TERMINATED" })] } }));
  assert.equal((await readTrialsById(["NCT00000009"], byId.fetchImpl))[0]?.status, "TERMINATED");
  assert.equal(byId.asked[0]?.searchParams.get("filter.ids"), "NCT00000009");

  assert.ok(carriesTerm(["Impairment, Cognitive"], ["cognitive impairment"]));
  assert.ok(carriesTerm(["Seizures"], ["seizure"]) && carriesTerm(["Partial Seizure"], ["seizures"]));
  assert.ok(!carriesTerm(["Urinary retention", "Tract infection"], ["urinary tract infection"]), "the words must sit in one text");
  assert.equal(ingredientQuery(watch("a"), TODAY), null);
  assert.match(ingredientQuery(watch("a", { ingredientTerms: ["topiramate"] }), TODAY)!, /RANGE\[2025-12-22,MAX\]/);
  assert.match(diseaseQuery(watch("a", { childrenOnly: true }))!, /AREA\[LocationCountry\]Egypt.*AREA\[StdAge\]CHILD/);
  assert.equal(readStudy(study({ id: "NCT1" })), null);
  const read = readStudy(study({ countries: ["Egypt", "Egypt", "Canada"], id: "NCT00000001", title: "A &amp; B" }))!.trial;
  assert.deepEqual([read.title, read.countries, read.startDate], ["A & B", ["Canada", "Egypt"], "2026-05"]);
}

export function runClinicalTrialsBoardTests() {
  const products = [
    { id: "ivyronc", line: "Pedia", productCodes: ["IV001"] },
    { id: "saginko", line: "Anti Infective", productCodes: ["SA001"] },
    { id: "osteosat", line: "Anti Infective", productCodes: ["OS001"] },
  ];
  const owned = (codes: string[] | null, lines: string[]) =>
    [...ownedWatchIds(products, { allowedLineNames: new Set(lines), allowedProductCodes: codes && new Set(codes) })];
  assert.deepEqual(owned(["IV001", "OS001"], ["Pedia", "Anti infective"]), ["ivyronc", "osteosat"], "the products on the login win over its lines");
  assert.deepEqual(owned(null, ["Anti infective"]), ["saginko", "osteosat"], "a login with no product list owns its line, however the line is spelt");
  assert.deepEqual(owned([], ["Pedia"]), []);
  const trials = [
    trial({ countries: ["Egypt"], nctId: "NCT00000001" }),
    trial({ firstPosted: "2020-01-01", matches: [{ kind: "ingredient", watchId: "b" }], nctId: "NCT00000002", sponsorClass: "OTHER" }),
    trial({ firstPosted: "2020-01-01", nctId: "NCT00000003", previousStatus: "RECRUITING", status: "TERMINATED", statusChangedAt: "2026-12-20T07:00:00Z" }),
    trial({ matches: [{ kind: "disease", watchId: "off" }], nctId: "NCT00000004" }),
  ];
  const watches = [watch("a"), watch("b"), watch("off", { active: false })];
  const board = (params: Record<string, string>, own: string[] = []) =>
    buildBoard({ filters: readFilters(params, watches, own.length > 0), ownWatchIds: new Set(own), todayIso: TODAY, trials, watches });

  assert.deepEqual(board({}).figures, { changed: 1, egypt: 1, fresh: 1, live: 2 }, "a product no longer followed is counted nowhere");
  assert.equal(board({}).total, 2, "the list opens on what is running");
  // Every figure's link lists exactly the number it shows.
  assert.equal(board({ egypt: "1" }).total, 1);
  assert.equal(board({ recent: "new", status: "all" }).total, 1);
  assert.equal(board({ recent: "changed", status: "all" }).total, 1);
  assert.equal(board({}, ["b"]).rows[0]?.nctId, "NCT00000002", "a Product Manager opens on the products they hold");
  assert.equal(board({ product: "all" }, ["b"]).total, 2, "and can see every product");
  assert.equal(board({ product: "mine" }).total, 2, "somebody with no products of their own is never shown an empty list");
  assert.equal(board({ sponsor: "company", status: "all" }).total, 2);
  assert.equal(board({ kind: "ingredient" }).total, 1);

  const many = Array.from({ length: TRIALS_PER_PAGE + 1 }, (_, index) => trial({ nctId: `NCT1${String(index).padStart(7, "0")}` }));
  const last = buildBoard({ filters: readFilters({ page: "9" }, watches, false), ownWatchIds: new Set(), todayIso: TODAY, trials: many, watches });
  assert.deepEqual([last.page, last.pages, last.rows.length], [2, 2, 1]);
  assert.equal(filterQuery(readFilters({ page: "3", q: "topiramate" }, watches, false), { egypt: true }), "product=all&egypt=1&q=topiramate");

  assert.equal(phaseLabel(trials[0]!), "Phase 2 and phase 3");
  assert.deepEqual([trialDateLabel("2026-12-02"), trialDateLabel("2026-05"), trialDateLabel(null)], ["2 Dec 2026", "May 2026", "Not given"]);
}

export function runClinicalTrialsSaveTests() {
  const read: RegistryTrial = readStudy(study({ id: "NCT00000001", status: "COMPLETED" }))!.trial;
  const now = "2026-12-22T07:00:00.000Z";
  const first = trialUpsertRow(read, undefined, now);
  assert.deepEqual([first.previous_status, first.status_changed_at], [null, null], "the first read of a trial is not a change");
  const moved = trialUpsertRow(read, { previous_status: null, status: "RECRUITING", status_changed_at: null }, now);
  assert.deepEqual([moved.previous_status, moved.status_changed_at], ["RECRUITING", now]);
  const same = trialUpsertRow(read, { previous_status: "RECRUITING", status: "COMPLETED", status_changed_at: "2026-12-01" }, now);
  assert.deepEqual([same.previous_status, same.status_changed_at], ["RECRUITING", "2026-12-01"], "a second read keeps the change it saw");

  assert.deepEqual(readTerms('Epilepsy, "migraine" OR x;epilepsy'), ["epilepsy", "migraine or x"], "nobody can type search syntax into the registry");
  assert.equal(readWatchInput({ productName: "Conviban" }).ok, false);
  assert.equal(readWatchInput({ diseaseTerms: "PD", productName: "Conviban" }).ok, false, "two letters match other diseases");
  assert.equal(readWatchInput({ diseaseTerms: "epilepsy", productName: "Conviban" }).ok, true);
}

export async function runClinicalTrialsRefreshTests() {
  const match = (nctId: string) => ({ clinical_trial_matches: [{ watch_id: "w1" }], nct_id: nctId, previous_status: null, status: "RECRUITING", status_changed_at: null });
  const watchRow = (id: string, words: string) => ({ active: true, children_only: false, disease_terms: [words], id, ingredient_terms: [], last_checked_at: null, last_error: null, line: null, product_codes: [], product_name: id, sort: 1 });
  const standIn: StandIn = {
    tables: {
      clinical_trial_matches: ["NCT00000001", "NCT00000002", "NCT00000003"].map((nct_id) => ({ kind: "disease", nct_id, watch_id: "w1" })),
      clinical_trial_watches: [watchRow("w1", "epilepsy"), watchRow("w2", "migraine")],
      clinical_trials: ["NCT00000001", "NCT00000002", "NCT00000003"].map(match),
    },
  };
  // 1 is still found. 2 is still running but is not about epilepsy. 3 has finished. Migraine cannot be read.
  const { fetchImpl } = answering((url) => {
    if (url.searchParams.get("filter.ids")) {
      return { body: { studies: [study({ conditions: ["Lung Cancer"], id: "NCT00000002" }), study({ conditions: ["Epilepsy"], id: "NCT00000003", status: "COMPLETED" })] } };
    }
    if (url.searchParams.get("query.term")?.includes("migraine")) return { body: {}, status: 500 };
    return { body: { studies: [study({ conditions: ["Epilepsy"], id: "NCT00000001" })] } };
  });
  await withPostgrestStandIn(standIn, async (seen) => {
    const dry = await refreshClinicalTrials({ dryRun: true, fetchImpl });
    assert.deepEqual([dry.checked, dry.changed, dry.removed, dry.failed.map((item) => item.product)], [1, 1, 1, ["w2"]]);
    assert.equal(seen.filter((entry) => entry.kind === "write").length, 0, "a dry run writes nothing");
    await refreshClinicalTrials({ fetchImpl });
  });
  assert.deepEqual(
    standIn.tables.clinical_trial_matches!.map((row) => row.nct_id).sort(),
    ["NCT00000001", "NCT00000003"],
    "a running trial that no longer fits leaves the product; one that finished stays",
  );
  const ended = standIn.tables.clinical_trials!.find((row) => row.nct_id === "NCT00000003")!;
  assert.deepEqual([ended.status, ended.previous_status], ["COMPLETED", "RECRUITING"]);
  const [read, unread] = standIn.tables.clinical_trial_watches!;
  assert.ok(read!.last_checked_at && !read!.last_error);
  assert.ok(!unread!.last_checked_at && String(unread!.last_error).includes("500"), "a product that could not be read says so and keeps its old date");
}

export function runClinicalTrialsWiringTests() {
  // The whole Marketing department sees it (owner, 2026-12-22): the page opens AND the sidebar offers it.
  const seats: Array<[PhoenixRole, boolean, boolean]> = [
    ["Product Manager", true, false],
    ["Group Product Manager", true, true],
    ["Marketing Manager", true, true],
    ["Medical Rep", false, false],
    ["District Manager", false, false],
  ];
  for (const [role, opens, edits] of seats) {
    const held: readonly string[] = permissionMatrix[role].marketing_functions ?? [];
    assert.deepEqual(
      [held.includes("read"), held.includes("approve")],
      [opens, edits],
      `${role}: opens the page, changes the words`,
    );
    assert.equal(resolveEmployeePortalNavVisibility(role, role, null, "Marketing").showMarketingFunctionsTab, opens, `${role}: sidebar`);
  }
  const source = (path: string) => stripComments(readFileSync(path, "utf8"));
  assert.match(source("app/api/clinical-trials/watches/route.ts"), /assertPermission\(access, "marketing_functions", "approve"\)/);
  for (const page of ["app/(admin)/admin/clinical-trials/page.tsx", "app/employee-portals/clinical-trials/page.tsx"]) {
    assert.match(source(page), /if \(!\(await canAccess\(access, "marketing_functions", "read"\)\)\) \{\s*redirect\(/, `${page} keeps its own gate`);
  }
  const slug = "phoenix-clinical-trials-refresh";
  assert.equal(findJobSchedule(slug)?.schedule, "53 8 * * 0");
  const job = (JOBS as Record<string, { path: string; schedule: Record<string, number[]> }>)["clinical-trials-refresh"];
  assert.deepEqual([job?.path, job?.schedule.hours, job?.schedule.minutes, job?.schedule.wdays], ["/api/cron/clinical-trials-refresh", [8], [53], [0]]);
  assert.equal(findAccessRegistryEntry("/api/cron/clinical-trials-refresh", "GET")?.authMode, "cron-secret");
  assert.deepEqual(INTEGRATIONS.find((entry) => entry.id === "clinicaltrials-gov")?.health, { kind: "heartbeat", slugs: [slug] });
}
