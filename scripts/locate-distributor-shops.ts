// Place the Ibn Sina and Pharma Overseas pharmacies from their sheet rows, for the list a rep chooses from on
// Customer potential (owner, 17 Dec 2026). Run by Claude, from the code, never by the owner.
//
//   node --experimental-strip-types --experimental-specifier-resolution=node \
//     --import ./tests/register-alias-loader.mjs --env-file=.env.local \
//     scripts/locate-distributor-shops.ts --step <search|suggestions|listing> [--apply] [--limit 200]
//
// Without --apply it asks Google nothing and writes nothing: it says how many free questions are left this month.
// The rule is src/lib/venues/distributor-shop-location.ts and the hourly job (marketing-list-check) does the same
// work, so this is for a first run or a catch-up. The month's free allowance is never passed, whatever --limit says.

import { checkSearchedPlaces, freeLookupsLeft, searchDistributorShops } from "@/lib/venues/distributor-shop-location-service";

import { refuseUnknownFlags } from "./lib/refuse-arguments.mjs";

refuseUnknownFlags({ name: "locate-distributor-shops", entry: import.meta.url, known: ["--apply", "--limit", "--step"] });

const PARALLEL = 8;

function valueOf(flag: string): string | undefined {
  const at = process.argv.indexOf(flag);
  return at >= 0 ? process.argv[at + 1] : undefined;
}

async function main() {
  const limit = Number(valueOf("--limit") ?? 200);
  if (!Number.isInteger(limit) || limit < 1) throw new Error("--limit takes a whole number, 1 or more");
  const step = valueOf("--step");
  if (step !== "search" && step !== "suggestions" && step !== "listing") throw new Error("--step takes search, suggestions or listing");
  console.log(`free questions left this month: ${JSON.stringify(await freeLookupsLeft())}`);
  if (!process.argv.includes("--apply")) {
    console.log(`dry run: nothing asked of Google, nothing written. With --apply this run does up to ${limit}.`);
    return;
  }
  const options = { limit, parallel: PARALLEL };
  console.log(JSON.stringify(step === "search" ? await searchDistributorShops(options) : await checkSearchedPlaces(step, options)));
}

// The exit code is set and the process left to end by itself: ending it with a connection still closing aborts on Windows.
main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
