/**
 * The pharmacy register: one run. Every distributor's list is read and compared, what is certain is saved, and what is
 * not is put to the Super Admin.
 *
 * Nothing is told to anybody and nothing outside the three `pharmacy_register` tables is written.
 */

import { randomUUID } from "node:crypto";

import { groupPharmacies } from "@/lib/pharmacy-register/pharmacy-groups";
import { listsReadShort, planRegister, type RegisterPlan } from "@/lib/pharmacy-register/register-plan";
import { loadRegisterSources } from "@/lib/pharmacy-register/server/register-sources";
import { REGISTER_COMPANIES, type Pause } from "@/lib/pharmacy-register/sheet-shops";
import { getSupabaseAdmin, toQueryError } from "@/lib/supabase/server";

const PHARMACIES_A_SAVE = 500;
const QUESTIONS_A_SAVE = 1000;
/**
 * More pharmacies than this lost from a night's lists means a list was not read, not that shops closed. The run then
 * writes nothing.
 */
const FEWEST_SHOPS = 60_000;

export type RegisterRunResult = {
  dryRun: boolean;
  shops: number;
  created: number;
  codes: number;
  refreshed: number;
  asked: number;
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

export async function planRegisterRun(): Promise<{ plan: RegisterPlan; shops: number }> {
  const pause = breathing();
  const { world, brickWords, known, stored } = await loadRegisterSources(pause);
  if (world.shops.length < FEWEST_SHOPS) throw new Error(`Only ${world.shops.length} pharmacies were read from the distributors' lists, so the pharmacy register was left as it is.`);
  const short = listsReadShort(world.shops, stored);
  if (short.length > 0) throw new Error(`The list of ${short.map((company) => REGISTER_COMPANIES[company]).join(", ")} was read short, so the pharmacy register was left as it is.`);
  return { plan: planRegister(await groupPharmacies(world, brickWords, known, pause), brickWords, stored), shops: world.shops.length };
}

export async function saveRegisterPlan(plan: RegisterPlan): Promise<Omit<RegisterRunResult, "dryRun" | "shops" | "detail">> {
  const done = { created: 0, codes: 0, refreshed: 0, asked: 0, closed: 0 };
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
  return done;
}

export async function runPharmacyRegister({ dryRun = false }: { dryRun?: boolean } = {}): Promise<RegisterRunResult> {
  const { plan, shops } = await planRegisterRun();
  const counted = { created: plan.create.length, codes: [...plan.create, ...plan.add].reduce((sum, { codes }) => sum + codes.length, 0), refreshed: plan.refresh.length, asked: plan.questions.length, closed: 0 };
  const done = dryRun ? counted : await saveRegisterPlan(plan);
  const detail = `${shops} pharmacies read · ${done.created} new Sato codes · ${done.codes} distributor codes linked or updated · ${done.asked} questions open`;
  return { dryRun, shops, ...done, detail };
}
