/**
 * The pharmacy register: one run. Every distributor's list is read and compared, what is certain is saved, what the checker
 * is surest of is linked, and the rest is put to the Super Admin with what speaks about it.
 *
 * Nothing is told to anybody and nothing outside the `pharmacy_register` tables is written.
 */

import { randomUUID } from "node:crypto";

import { describeThrown } from "@/lib/error-monitor/describe-thrown";
import { logWarning } from "@/lib/observability/log";
import { groupPharmacies } from "@/lib/pharmacy-register/pharmacy-groups";
import { pairsToCheck, witnessesOf, wordsToAsk } from "@/lib/pharmacy-register/pair-witnesses";
import { listsReadShort, planRegister, surestPairs, type RegisterPlan } from "@/lib/pharmacy-register/register-plan";
import { loadRegisterSources, type RegisterSources } from "@/lib/pharmacy-register/server/register-sources";
import { askGoogleForAddresses, loadAddressPlaces, loadDirectoryEntries, refreshDirectories } from "@/lib/pharmacy-register/server/witness-sources";
import { REGISTER_COMPANIES, type Pause } from "@/lib/pharmacy-register/sheet-shops";
import { getSupabaseAdmin, toQueryError } from "@/lib/supabase/server";

const PHARMACIES_A_SAVE = 500;
const QUESTIONS_A_SAVE = 1000;
/**
 * More pharmacies than this lost from a night's lists means a list was not read, not that shops closed. The run then
 * writes nothing.
 */
const FEWEST_SHOPS = 60_000;
/** Addresses asked of Google in one night: a minute and a half of asking. A night brings a few dozen new ones. */
const ADDRESSES_A_NIGHT = 700;
/** Pairs the checker may link in one night, so a list written wrongly cannot join hundreds of shops. The rest wait a night. */
const LINKS_A_NIGHT = 100;

export type RegisterRunResult = {
  dryRun: boolean;
  shops: number;
  created: number;
  codes: number;
  refreshed: number;
  asked: number;
  /** Pairs the checker linked by itself. */
  linked: number;
  closed: number;
  detail: string;
};

async function call(name: string, args: Record<string, unknown>): Promise<Record<string, number>> {
  const { data, error } = await getSupabaseAdmin().rpc(name, args);
  if (error) throw toQueryError(error);
  return (data ?? {}) as Record<string, number>;
}

const parts = <Item>(list: readonly Item[], size: number): Item[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, at) => list.slice(at * size, (at + 1) * size));

/** Lets the server answer whatever waits, at most every 40 ms: the comparison is some 15 seconds of unbroken work. */
function breathing(): Pause {
  let last = Date.now();
  return async () => {
    if (Date.now() - last < 40) return;
    await new Promise((resolve) => setImmediate(resolve));
    last = Date.now();
  };
}

type Grouped = Awaited<ReturnType<typeof groupPharmacies>>;

/**
 * Lays beside each question what speaks about it. 🔴 It never fails a run: the pairs are then put to the Super Admin as
 * they were before, with the evidence the last run found.
 */
async function withWitnesses(plan: RegisterPlan, { questions, groups }: Grouped, { world, brickNames, brickWords }: RegisterSources, ask: { most: number }, pause: Pause): Promise<{ plan: RegisterPlan; said: string }> {
  try {
    const read = ask.most > 0 ? await refreshDirectories() : 0;
    const [places, entries, pairs] = await Promise.all([loadAddressPlaces(), loadDirectoryEntries(), pairsToCheck(questions, groups, world, pause)]);
    // An address is asked only when the other side has one to lay it against.
    const words = pairs.flatMap((pair) => {
      const both = wordsToAsk(pair, brickNames);
      return both.every(Boolean) ? both : [];
    });
    const { asked, waiting } = ask.most > 0 ? await askGoogleForAddresses(words, places, ask.most) : { asked: 0, waiting: 0 };
    const witnesses = await witnessesOf(questions, pairs, { places, entries, brickNames, brickWords }, pause);
    return {
      plan: { ...plan, questions: plan.questions.map((question, at) => ({ ...question, ...witnesses[at] })) },
      said: `${asked} addresses asked of Google, ${waiting} waiting · ${read} public lists read again`,
    };
  } catch (error) {
    logWarning("The pharmacy register's waiting pairs were saved without what speaks about them", { error, labels: { event: "pharmacy_witnesses_not_read" } });
    return { plan, said: `the evidence was not read: ${describeThrown(error).slice(0, 200)}` };
  }
}

/** `addresses` is how many Google may be asked; at 0 nothing outside Phoenix is read. */
export async function planRegisterRun({ addresses = 0 }: { addresses?: number } = {}): Promise<{ plan: RegisterPlan; shops: number; said: string }> {
  const pause = breathing();
  const sources = await loadRegisterSources(pause);
  const { world, brickWords, known, stored } = sources;
  if (world.shops.length < FEWEST_SHOPS) throw new Error(`Only ${world.shops.length} pharmacies were read from the distributors' lists, so the pharmacy register was left as it is.`);
  const short = listsReadShort(world.shops, stored);
  if (short.length > 0) throw new Error(`The list of ${short.map((company) => REGISTER_COMPANIES[company]).join(", ")} was read short, so the pharmacy register was left as it is.`);
  const grouped = await groupPharmacies(world, brickWords, known, pause);
  return { ...(await withWitnesses(planRegister(grouped, brickWords, stored), grouped, sources, { most: addresses }, pause)), shops: world.shops.length };
}

export async function saveRegisterPlan(plan: RegisterPlan): Promise<Omit<RegisterRunResult, "dryRun" | "shops" | "detail">> {
  const done = { created: 0, codes: 0, refreshed: 0, asked: 0, linked: 0, closed: 0 };
  const saved = (answer: Record<string, number>) => {
    done.created += answer.created ?? 0;
    done.codes += answer.codes ?? 0;
    done.refreshed += answer.refreshed ?? 0;
  };
  // One after the other: the Sato codes are given in the order the pharmacies are sent.
  for (const create of parts(plan.create, PHARMACIES_A_SAVE)) saved(await call("phx_pharmacy_register_save", { p_create: create, p_add: [], p_refresh: [] }));
  for (const add of parts(plan.add, PHARMACIES_A_SAVE)) saved(await call("phx_pharmacy_register_save", { p_create: [], p_add: add, p_refresh: [] }));
  for (const refresh of parts(plan.refresh, PHARMACIES_A_SAVE)) saved(await call("phx_pharmacy_register_save", { p_create: [], p_add: [], p_refresh: refresh }));

  const run = randomUUID();
  const asked = parts(plan.questions, QUESTIONS_A_SAVE);
  if (asked.length === 0) asked.push([]);
  for (const [at, questions] of asked.entries()) {
    const answer = await call("phx_pharmacy_register_ask", { p_run: run, p_questions: questions, p_last: at === asked.length - 1 });
    done.asked += answer.asked ?? 0;
    done.closed += answer.closed ?? 0;
  }
  const surest = surestPairs(plan);
  if (surest.length > 0) done.linked = (await call("phx_pharmacy_register_link_surest", { p_pairs: surest, p_most: LINKS_A_NIGHT })).linked ?? 0;
  return done;
}

export async function runPharmacyRegister({ dryRun = false, addresses = ADDRESSES_A_NIGHT }: { dryRun?: boolean; addresses?: number } = {}): Promise<RegisterRunResult> {
  const { plan, shops, said } = await planRegisterRun({ addresses: dryRun ? 0 : addresses });
  const counted = { created: plan.create.length, codes: [...plan.create, ...plan.add].reduce((sum, { codes }) => sum + codes.length, 0), refreshed: plan.refresh.length, asked: plan.questions.length, linked: Math.min(surestPairs(plan).length, LINKS_A_NIGHT), closed: 0 };
  const done = dryRun ? counted : await saveRegisterPlan(plan);
  const detail = `${shops} pharmacies read · ${done.created} new Sato codes · ${done.codes} distributor codes linked or updated · ${done.linked} pairs linked by the checker · ${done.asked - done.linked} questions open · ${said}`;
  return { dryRun, shops, ...done, detail };
}
