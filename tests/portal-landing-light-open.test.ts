import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripComments } from "./support/comment-strip.ts";

/**
 * The portal landing, where a rep's own day lives, opens without other people's code (owner, 19 Dec 2026: "shrink
 * the Today tab for weak signal"). The landing is one page for every role, so every client card any role's home
 * drew sat in one download: the rep on a weak signal fetched the hiring manager's interview card, the Marketing
 * Manager's inbox, the managers' CV folders row, the whole Phoenix CRM form kit for one "Best order" button, and the
 * map code before his day could answer a tap. Measured on the dev build that day, the landing's own code went from
 * about 249 KB to 113 KB compressed. These pins keep it that way.
 */

const read = (path: string) => stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));

/** Every static `import … from` / `export … from` in a file, with whether it is type-only. */
function staticImports(source: string): Array<{ path: string; typeOnly: boolean; clause: string }> {
  return [...source.matchAll(/(?:^|\n)\s*(import|export)\s+([^;]*?)\s+from\s+"([^"]+)"/g)].map((match) => ({
    path: match[3],
    typeOnly: /^type\s/.test(match[2]),
    clause: match[2],
  }));
}

const valueImportsOf = (source: string, path: string) => staticImports(source).filter((entry) => entry.path === path && !entry.typeOnly);

/** Each later card, the file that draws it, and the server files that place it on a landing. */
const LATER_CARDS = [
  {
    name: "MyMapCardMap",
    file: "@/components/phoenix-crm/my-map/my-map-card-map",
    users: ["src/components/phoenix-crm/my-map/my-map-snapshot-card.tsx"],
  },
  {
    name: "MyInterviewsCard",
    file: "@/components/employee-portal/my-interviews-card",
    users: ["src/components/employee-portal/portal-command-center.tsx"],
  },
  {
    name: "RepRankShare",
    file: "@/components/employee-portal/rep-rank-share",
    users: ["src/components/employee-portal/rep-identity-panel.tsx"],
  },
  {
    name: "MmInboxClient",
    file: "@/components/employee-portal/dashboards/mm-inbox-client",
    users: ["src/components/employee-portal/dashboards/marketing-manager-command-center.tsx"],
  },
  {
    name: "ManagerCvFoldersRow",
    file: "@/components/employee-portal/dashboards/manager-cv-folders-row",
    users: [
      "src/components/employee-portal/dashboards/dsm-command-center.tsx",
      "src/components/employee-portal/dashboards/nsm-command-center.tsx",
      "src/components/employee-portal/dashboards/rm-command-center.tsx",
    ],
  },
] as const;

export function runPortalLandingLightOpenTests() {
  // 1. The later cards are each their own download, and the landing places them from landing-later.tsx only.
  const later = read("src/components/employee-portal/landing-later.tsx");
  assert.match(later, /^\s*"use client";/, "landing-later.tsx is a client module, so next/dynamic may split each card off");
  assert.equal(
    staticImports(later).filter((entry) => entry.path !== "next/dynamic").length,
    0,
    "landing-later.tsx imports no card statically; each arrives through its own import()",
  );
  for (const card of LATER_CARDS) {
    assert.match(
      later,
      new RegExp(`export const ${card.name} = dynamic\\(\\(\\) =>\\s*import\\("${card.file.replace(/\//g, "\\/")}"\\)\\.then\\(\\(mod\\) => mod\\.${card.name}\\)`),
      `${card.name} is its own download, asked for only by a page that draws it`,
    );
    for (const user of card.users) {
      const source = read(user);
      assert.deepEqual(
        valueImportsOf(source, card.file).map((entry) => entry.clause),
        [],
        `${user} imports ${card.name} from its own file, which puts it back into every role's landing download`,
      );
      assert.ok(
        valueImportsOf(source, "@/components/employee-portal/landing-later").some((entry) => new RegExp(`\\b${card.name}\\b`).test(entry.clause)),
        `${user} places ${card.name} from landing-later.tsx`,
      );
    }
  }

  // 2. "Best order" carries one button; what the press shows downloads on the press.
  const island = read("src/components/employee-portal/rep-best-order.tsx");
  const islandImports = staticImports(island).filter((entry) => !entry.typeOnly);
  assert.deepEqual(
    islandImports.map((entry) => entry.path).sort(),
    ["@/components/phoenix-crm/crm-button", "react"],
    "the switch on his landing imports React and the button, nothing else: the order view, the request helper and the CRM kit wait for the press",
  );
  assert.match(island, /await import\("@\/components\/employee-portal\/rep-best-order-view"\)/, "the press downloads the order view");
  assert.match(island, /catch \{\s*setShown\(\{ kind: "failed", message: NO_SIGNAL \}\);\s*return;\s*\}/, "a press with no signal says so, and his plan stays");
  const view = read("src/components/employee-portal/rep-best-order-view.tsx");
  assert.match(view, /export async function fetchRepBestOrder\(\)/, "the read lives with the view it fills");
  assert.match(view, /export function RepBestOrderView\(/, "and so does what it shows");

  // 3. The button is a leaf: the CRM kit re-exports it, and it brings no kit with it.
  const button = read("src/components/phoenix-crm/crm-button.tsx");
  assert.deepEqual(
    staticImports(button).filter((entry) => !entry.typeOnly).map((entry) => entry.path).sort(),
    ["@/lib/utils", "lucide-react"],
    "crm-button.tsx imports only cn and the spinner icon, never the searchable select, the step form or the combo boxes",
  );
  assert.match(button, /rounded-none/, "the button keeps its square edges");
  const ui = read("src/components/phoenix-crm/ui.tsx");
  assert.match(
    ui,
    /export \{ CrmButton, type CrmButtonVariant \} from "@\/components\/phoenix-crm\/crm-button";/,
    "every screen that imports CrmButton from ui.tsx still gets the same button",
  );
  assert.doesNotMatch(ui, /export function CrmButton\(/, "there is one button, not two that can drift apart");
}
