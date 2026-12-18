import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { stripComments } from "./support/comment-strip.ts";

/**
 * The Plan opens without the rule files it never runs (owner, 19 Dec 2026: "shrink the Plan page"). The plan
 * board needed two things from two heavy files: the venue's daily cap (`sharedPlanCapRefusal`, in
 * shared-place-rules.ts) and the "Needs the full name" tag (in pm-name-rules.ts). Those two imports dragged
 * in capturing a venue, the entry rules, the signboard reader and the campaign name matcher, so a rep on a
 * weak signal downloaded about 135 KB of the Plan's 325 KB (gzipped, dev build that day) that no plan screen
 * runs. The cap now lives in shared-place-cap.ts and the tag in full-name-words.ts, both with no imports,
 * and the heavy files re-export them so every other importer is unchanged. These pins walk the plan
 * board's static imports and refuse the day one of the heavy files comes back.
 */

const ROOT = new URL("../", import.meta.url);
const read = (path: string) => stripComments(readFileSync(new URL(path, ROOT), "utf8"));

/** The files the plan board must never download, and why each is heavy. */
const HEAVY = {
  "src/lib/phoenix-crm/shared-place-rules.ts": "capturing and seating a venue",
  "src/lib/phoenix-crm/pm-name-rules.ts": "reading a signboard against a doctor's name",
  "src/lib/phoenix-crm/entry-rules.ts": "the door's place rules",
  "src/lib/phoenix-crm/signboard-rules.ts": "the signboard reader",
} as const;

/** Every static `import … from` / `export … from` in a file, with whether it is erased at build. */
function staticImports(source: string): Array<{ path: string; typeOnly: boolean }> {
  return [...source.matchAll(/(?:^|\n)\s*(?:import|export)\s+([^;]*?)\s+from\s+"([^"]+)"/g)].map((match) => {
    const clause = match[1].trim();
    const inline = /^\{([\s\S]*)\}$/.exec(clause);
    const names = inline ? inline[1].split(",").map((name) => name.trim()).filter(Boolean) : [];
    return {
      path: match[2],
      typeOnly: /^type\s/.test(clause) || (names.length > 0 && names.every((name) => /^type\s/.test(name))),
    };
  });
}

/** `@/x` and `./x` to a file in this repository, or null for a package. */
function resolve(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = `src/${spec.slice(2)}`;
  else if (spec.startsWith(".")) base = new URL(spec, new URL(from, ROOT)).pathname.slice(ROOT.pathname.length);
  else return null;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) {
    if (/\.tsx?$/.test(candidate) && existsSync(new URL(candidate, ROOT))) return candidate;
  }
  return null;
}

/** The plan board's whole static download: every file reached through a value import, with the path to it. */
function walk(start: string): Map<string, string[]> {
  const reached = new Map<string, string[]>([[start, [start]]]);
  const queue = [start];
  while (queue.length > 0) {
    const file = queue.shift() as string;
    for (const entry of staticImports(read(file))) {
      if (entry.typeOnly) continue;
      const target = resolve(file, entry.path);
      if (!target || reached.has(target)) continue;
      reached.set(target, [...(reached.get(file) ?? []), target]);
      queue.push(target);
    }
  }
  return reached;
}

export async function runPhoenixCrmPlanLightOpenTests() {
  // 1. The plan board's download reaches none of the heavy rule files.
  const reached = walk("src/components/phoenix-crm/plan-board.tsx");
  assert.ok(reached.size > 30, `the walk found the plan board's imports (${reached.size}); a walk that finds none proves nothing`);
  for (const file of [
    "src/lib/phoenix-crm/plan-rules.ts",
    "src/components/phoenix-crm/plan-day-panel.tsx",
    "src/lib/phoenix-crm/shared-place-cap.ts",
    "src/lib/phoenix-crm/full-name-words.ts",
  ]) {
    assert.ok(reached.has(file), `the walk reaches ${file}, which the plan board uses`);
  }
  for (const [file, what] of Object.entries(HEAVY)) {
    const chain = reached.get(file);
    assert.equal(
      chain,
      undefined,
      `the plan board downloads ${file} (${what}) through ${chain?.join(" → ")}; take the one thing it needs from the light file instead`,
    );
  }

  // 2. The light files stand alone, so they can never pull the heavy ones back in.
  for (const file of ["src/lib/phoenix-crm/shared-place-cap.ts", "src/lib/phoenix-crm/full-name-words.ts"]) {
    assert.deepEqual(staticImports(read(file)), [], `${file} imports nothing`);
  }

  // 3. The heavy files still hand out the same objects, so their other importers did not change.
  const cap = await import("../src/lib/phoenix-crm/shared-place-cap.ts");
  const shared = await import("../src/lib/phoenix-crm/shared-place-rules.ts");
  for (const name of ["countSharedPlaceDays", "SHARED_PLACE_KINDS", "SHARED_PLACE_TITLE", "sharedPlanCapRefusal"] as const) {
    assert.equal(shared[name], cap[name], `shared-place-rules.ts re-exports ${name} from the light file`);
  }
  const words = await import("../src/lib/phoenix-crm/full-name-words.ts");
  const names = await import("../src/lib/phoenix-crm/pm-name-rules.ts");
  for (const name of ["FULL_NAME_NEEDED_TAG", "FULL_NAME_WRITE_BUTTON", "FULL_NAME_WRITE_SENTENCE", "fullNameNeededSentence"] as const) {
    assert.equal(names[name], words[name], `pm-name-rules.ts re-exports ${name} from the light file`);
  }

  // 4. The words did not change on the way.
  assert.equal(words.FULL_NAME_NEEDED_TAG, "Needs the full name");
  assert.equal(
    cap.sharedPlanCapRefusal({
      items: [1, 2, 3, 4].map(() => ({ planDate: "2026-12-20", sharedPlaceId: "v1" })),
      venues: new Map([["v1", { sharedPlaceId: "v1", name: "Al Salam", kind: "medical_centre" as const }]]),
      cap: 3,
      dayLabel: () => "Sunday",
      forSend: true,
    }),
    "Al Salam has 4 visits on Sunday. One medical centre holds 3 visits a day at most. Take one off that day, save, then send.",
  );
}
