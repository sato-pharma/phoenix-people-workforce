// Place the Ibn Sina and Pharma Overseas pharmacies from their sheet address, for the list a rep chooses from on
// Customer potential (owner, 17 Dec 2026). Run by Claude, from the code, never by the owner.
//
//   node --experimental-strip-types --experimental-specifier-resolution=node \
//     --import ./tests/register-alias-loader.mjs --env-file=.env.local \
//     scripts/locate-distributor-shops.ts [--apply] [--limit 200]
//
// Without --apply it asks Google nothing and writes nothing: it says how many lookups are left this month. The rule
// is src/lib/venues/distributor-shop-location.ts and the hourly job (marketing-list-check) does the same work, so
// this is for a first run or a catch-up. The month's free allowance is counted from the table and is never passed,
// whatever --limit says.

import { locateDistributorShops, shopLookupsLeft } from "@/lib/venues/distributor-shop-location-service";

import { refuseUnknownFlags } from "./lib/refuse-arguments.mjs";

refuseUnknownFlags({ name: "locate-distributor-shops", entry: import.meta.url, known: ["--apply", "--limit"] });

const PARALLEL = 8;

async function main() {
  const at = process.argv.indexOf("--limit");
  const limit = at >= 0 ? Number(process.argv[at + 1]) : 200;
  if (!Number.isInteger(limit) || limit < 1) throw new Error("--limit takes a whole number of shops, 1 or more");
  console.log(`lookups left this month: ${await shopLookupsLeft()}`);
  if (!process.argv.includes("--apply")) {
    console.log(`dry run: nothing asked of Google, nothing written. With --apply this run asks about up to ${limit}.`);
    return;
  }
  console.log(JSON.stringify(await locateDistributorShops({ limit, parallel: PARALLEL })));
}

// The exit code is set and the process left to end by itself: ending it with a connection still closing aborts on Windows.
main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
