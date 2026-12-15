// Run by tests/crm-roster-age-limit.test.ts in a process of its own.
//
// The suite maps `next/cache` to a stub that keeps nothing, so it cannot show what Next's own
// `unstable_cache` does when a refresh fails: it hands back the old copy and only logs. Here the app's own
// loaders run on Next's REAL function, inside a real request scope, over an in-memory store and a stand-in
// database that can be switched off, with a clock this file moves. Nothing leaves the machine.
import { AsyncLocalStorage } from "node:async_hooks";
import { createRequire, registerHooks } from "node:module";

// Next's storage takes AsyncLocalStorage from globalThis when it is first imported.
globalThis.AsyncLocalStorage = AsyncLocalStorage;
// Required once, then handed to the app as a small module: imported directly through the suite's loader, the
// package's CommonJS file reaches the app without its names.
globalThis.realNextCache = createRequire(import.meta.url)("next/cache.js");
const names = ["unstable_cache", "revalidatePath", "revalidateTag", "unstable_noStore"];
registerHooks({
  resolve: (specifier, context, nextResolve) =>
    specifier === "next/cache" || specifier === "next/cache.js" ? { shortCircuit: true, url: "real-next-cache:" } : nextResolve(specifier, context),
  load: (url, context, nextLoad) =>
    url === "real-next-cache:"
      ? { format: "module", shortCircuit: true, source: `export const { ${names.join(", ")} } = globalThis.realNextCache;` }
      : nextLoad(url, context),
});

const { workAsyncStorage } = (await import("next/dist/server/app-render/work-async-storage.external.js")).default;
const { workUnitAsyncStorage } = (await import("next/dist/server/app-render/work-unit-async-storage.external.js")).default;
const { loadProductManagerRoster, loadTrainingManagerRoster } = await import("../../src/lib/phoenix-crm/server/manager-plan-writers.ts");
const { withPostgrestStandIn } = await import("./postgrest-stand-in.ts");

const realNow = Date.now.bind(Date);
let moved = 0;
Date.now = () => realNow() + moved;
const minutes = (count) => { moved += count * 60_000; };

const store = new Map();
const incrementalCache = {
  isOnDemandRevalidate: false,
  generateSimpleCacheKey: async (key) => key,
  get: async (key, { revalidate }) => {
    const entry = store.get(key);
    return entry ? { isStale: Date.now() - entry.at > revalidate * 1000, value: entry.value } : null;
  },
  set: async (key, value) => { store.set(key, { at: Date.now(), value }); },
};

/** One page request: what it was answered, then the refreshes Next leaves running behind it. */
async function request(load) {
  const work = { incrementalCache, route: "/admin/phoenix-crm" };
  const roster = await workAsyncStorage.run(work, () =>
    workUnitAsyncStorage.run({ headers: new Headers(), phase: "render", type: "request", url: { pathname: "/admin/phoenix-crm", search: "" } }, load));
  await Promise.all(Object.values(work.pendingRevalidates ?? {}));
  return roster.map((entry) => entry.hrId).join(",") || "nobody";
}

let down = false;
const failing = () => down ? { body: { code: "XX000", message: "the database is down" }, status: 400 } : null;
const login = (hrId, role) => ({ hr_id: hrId, is_active: true, login_id: hrId, role });
const person = (hrId, title) => ({ employment_status: "active", hr_id: hrId, job_title: title, manager_hr_id: null });
const tables = {
  app_auth_users: [login("PM-1", "Product Manager"), login("PM-2", "Product Manager"), login("TM-1", "Training Manager"), login("TM-2", "Training Manager")],
  app_error_events: [],
  employees: [person("PM-1", "Product Manager"), person("PM-2", "Product Manager"), person("TM-1", "Training Manager"), person("TM-2", "Training Manager")],
};

const out = {};
await withPostgrestStandIn({ failReads: { app_auth_users: failing, employees: failing }, tables }, async (seen) => {
  const reads = () => seen.filter((entry) => entry.kind === "read" && entry.table === "employees" && entry.params.get("select")?.includes("job_title")).length;
  for (const [name, load, hrId] of [["product", loadProductManagerRoster, "PM-1"], ["training", loadTrainingManagerRoster, "TM-1"]]) {
    const answers = {};
    const employee = tables.employees.find((row) => row.hr_id === hrId);
    employee.employment_status = "active";
    down = false;
    answers.first = await request(load);

    // The outage. Asked again and again, as pages do: each answer must not make the copy look newer.
    down = true;
    minutes(6);
    answers.sixMinutesDown = await request(load);
    minutes(8);
    answers.fourteenMinutesDown = await request(load);
    minutes(2);
    answers.sixteenMinutesDown = await request(load);
    minutes(60);
    answers.overAnHourDown = await request(load);

    down = false;
    answers.databaseBack = await request(load);

    // A quiet spell: nobody asked for an hour, the database is well, and the person left meanwhile.
    minutes(60);
    answers.afterAQuietHour = await request(load);
    employee.employment_status = "resigned";
    minutes(60);
    const before = reads();
    const together = await Promise.all(Array.from({ length: 20 }, () => request(load)));
    answers.leftDuringAQuietHour = [...new Set(together)].join(" | ");
    answers.readsForTwentyTogether = reads() - before;
    out[name] = answers;
  }
});
console.log(`ROSTER_LIMIT ${JSON.stringify(out)}`);
