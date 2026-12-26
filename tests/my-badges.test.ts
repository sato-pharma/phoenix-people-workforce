import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import ts from "typescript";

import { badgeRosette } from "../src/lib/badges/rosette.ts";
import { splitBadgeTitle } from "../src/lib/badges/badge-day.ts";
import { ISSUER_NAME } from "../src/lib/badges/open-badges.ts";
import { linkedInAddHref, loadMyBadges, type MyBadge } from "../src/lib/badges/my-badges.ts";
import { HOUSE_COLORS } from "../src/lib/hiring-pack/house-identity.ts";
import { encodeQrText, qrSvgPath } from "../src/lib/qr/qr-code.ts";
import { withPostgrestStandIn, type Row } from "./support/postgrest-stand-in.ts";

// A person sees their own badges on their own profile page, each with "Add to LinkedIn" (owner, 26 Dec 2026).

const row = (id: string, change: Row = {}): Row => ({
  achievement: "pv-training-completed",
  hr_id: "ZZ-0001",
  id,
  issued_at: "2026-12-14T22:30:00Z",
  jwt: `head.body.sign-${id}`,
  revoked_at: null,
  title: "PV training for all departments, 25 Feb 2026",
  ...change,
});

/** The real component, drawn by React. The runner loads no .tsx file, so its text (and its seal's) is compiled here. */
function draw(file: string, name: string, props: unknown): string {
  const realRequire = createRequire(import.meta.url);
  const { createElement } = realRequire("react") as { createElement: (type: unknown, props: unknown, ...children: unknown[]) => unknown };
  const { renderToStaticMarkup } = realRequire("react-dom/server") as { renderToStaticMarkup: (node: unknown) => string };
  const modules: Record<string, unknown> = {
    "@/components/badges/print-badge-button": { PrintBadgeButton: () => null },
    "@/components/ui/card": { Card: (card: { children?: unknown }) => createElement("section", null, card.children) },
    "@/lib/badges/open-badges": { ISSUER_NAME },
    "@/lib/badges/rosette": { badgeRosette },
    "@/lib/hiring-pack/house-identity": { HOUSE_COLORS },
    "@/lib/qr/qr-code": { encodeQrText, qrSvgPath },
    "lucide-react": { ExternalLink: () => null },
  };
  const load = (path: string): Record<string, unknown> => {
    const { outputText } = ts.transpileModule(readFileSync(path, "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    const exported: Record<string, unknown> = {};
    const find = (id: string) => (id === "@/components/badges/badge-seal" ? load("src/components/badges/badge-seal.tsx") : (modules[id] ?? realRequire(id)));
    new Function("require", "exports", outputText)(find, exported);
    return exported;
  };
  return renderToStaticMarkup(createElement(load(file)[name], props));
}

const drawCard = (badges: MyBadge[] | null) => draw("src/components/badges/my-badges-card.tsx", "MyBadgesCard", { badges });
const drawSheet = (name: "BadgeCertificate" | "BadgeNotice", props: unknown) => draw("src/components/badges/badge-certificate.tsx", name, props);

export function runMyBadgesLinkedInTests() {
  const badge = { achievement: "pv-training-completed" as const, id: "11111111-2222-4333-8444-555555555555", issuedAt: "2026-12-31T22:30:00Z", title: "PV training & more, 25 Feb 2026" };
  const url = new URL(linkedInAddHref(badge, "https://phoenix.test"));
  assert.equal(url.origin + url.pathname, "https://www.linkedin.com/profile/add");
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    certId: badge.id,
    certUrl: `https://phoenix.test/badges/${badge.id}`,
    issueMonth: "1",
    issueYear: "2027",
    name: "Pharmacovigilance training completed",
    organizationName: "Sato Pharma",
    startTask: "CERTIFICATION_NAME",
  }, "the public page's own facts and nothing else; the day is Cairo's");
  const passed = new URL(linkedInAddHref({ ...badge, achievement: "training-passed", title: "Cardiology, part 2, 14 Dec 2026" }));
  assert.equal(passed.searchParams.get("name"), "Cardiology, part 2", "a passed training goes by its own name, without its day");
  assert.match(passed.searchParams.get("certUrl")!, /^https:\/\/phoenix-hr\.satopharma\.com\/badges\//, "the live site, wherever the page was drawn");
}

export async function runMyBadgesReadTests() {
  const tables = {
    employee_open_badges: [
      row("old", { issued_at: "2026-10-01T08:00:00Z" }),
      row("new", { achievement: "coaching-completed", title: "Field coaching, 16 Dec 2026" }),
      row("withdrawn", { revoked_at: "2026-12-20T08:00:00Z" }),
      row("somebody-else", { hr_id: "ZZ-0002" }),
      row("unknown-kind", { achievement: "not-a-badge" }),
    ],
  };
  await withPostgrestStandIn({ tables }, async (seen) => {
    const mine = await loadMyBadges("zz-0001");
    assert.deepEqual(mine.map((badge) => [badge.pageHref, badge.name]), [["/badges/new", "Coaching completed"], ["/badges/old", "Pharmacovigilance training completed"]], "their own, newest first, never a withdrawn one or another person's");
    assert.ok(!/zz-?0001|@/i.test(JSON.stringify(mine)), "neither the HR ID nor an email address leaves with it");
    const asked = seen.length;
    assert.deepEqual([await loadMyBadges(null), await loadMyBadges("")], [[], []]);
    assert.equal(seen.length, asked, "a login with no employee behind it reads nothing");
    assert.ok(seen.every((entry) => entry.kind === "read"), "looking changes nothing");

    assert.deepEqual(mine[0], { ...mine[0], day: "16 Dec 2026", seal: "sign-new", title: "Field coaching" }, "only the signature leaves with it; the name and the day are two facts");
    const html = drawCard(mine);
    assert.ok(html.indexOf("Field coaching") < html.indexOf("Coaching completed"), "the training's own name leads, so two badges of one kind read apart");
    assert.equal(html.match(/Add to LinkedIn/g)?.length, 2);
    assert.equal(html.match(/<svg/g)?.length, 2, "each badge wears its own seal");
    assert.ok((html.match(/<path[^>]*>/g) ?? []).every((path) => path.includes('pathLength="1"')), "a line measured otherwise is drawn as dots once the seal has drawn itself");
    assert.match(html, /href="\/badges\/new"[^>]*target="_blank"/);
    assert.match(html, /Adding a badge is your choice/, "they are told what others will see before they press");
  });
  const failing = { status: 500, body: { message: "down" } };
  await withPostgrestStandIn({ failReads: { employee_open_badges: failing }, tables }, async () => {
    await assert.rejects(loadMyBadges("ZZ-0001"), "a read that failed is never an empty list");
  });
  assert.equal(drawCard([]), "", "nobody without a badge sees the card");
  assert.match(drawCard(null), /could not be loaded/);

  // Each profile page asks for the signed-in person's own badges, never for one the address names.
  const portal = readFileSync("app/employee-portals/profile/page.tsx", "utf8");
  assert.match(portal, /loadMyBadges\(access\.hrId\)/);
  assert.match(portal, /<MyBadgesCard badges=\{badges\}/);
  const admin = readFileSync("app/(admin)/admin/profile/page.tsx", "utf8");
  assert.match(admin, /\.eq\("login_id", access\.loginId\)/);
  assert.match(admin, /loadMyBadges\(profile\?\.hrId\)/);
  assert.match(admin, /<MyBadgesCard badges=\{badges\}/);
}

/** The badge's public page (owner, 26 Dec 2026: "premium polish its design"): the company's sheet, whole words, no HR ID. */
export function runBadgeCertificateTests() {
  assert.deepEqual(splitBadgeTitle("PV training, part 2, 25 Feb 2026"), { day: "25 Feb 2026", name: "PV training, part 2" });
  assert.deepEqual(splitBadgeTitle("Field coaching"), { day: null, name: "Field coaching" });

  const props = { achievement: "Pharmacovigilance training completed", criteria: "Attended it.", dayLabel: "Completed", downloadHref: "/d", issued: "15 Dec 2026", pageUrl: "https://phoenix.test/badges/1", recipientName: "Test Person Longname", recordHref: "/r", signature: "aaaa", title: "PV training" };
  const sheet = drawSheet("BadgeCertificate", { ...props, day: "25 Feb 2026" });
  for (const said of ["Test Person Longname", "PV training", "25 Feb 2026", "15 Dec 2026", "Verified by Sato Pharma", 'href="/d"', 'href="/r"', "sato-pharma-logo-on-light.svg"]) assert.ok(sheet.includes(said), said);
  assert.ok(sheet.includes(qrSvgPath(encodeQrText("https://phoenix.test/badges/1"), 0)), "the scan code opens this badge and no other");
  assert.ok(!/brand\/phoenix|truncate|line-clamp|rounded/i.test(sheet), "a page people outside open: Sato Pharma's own mark, square, and no word cut");
  assert.ok(!drawSheet("BadgeCertificate", { ...props, day: null }).includes(">Completed<"), "a badge that names no day shows no empty day");
  assert.match(drawSheet("BadgeCertificate", { ...props, day: null }), /Issued by<[\s\S]*Sato Pharma/, "and says who issued it, so the foot keeps its two sides");
  assert.deepEqual(badgeRosette("aaaa"), badgeRosette("aaaa"), "one badge, one rosette");
  assert.notDeepEqual(badgeRosette("aaaa"), badgeRosette("aaab"), "another signature, another rosette");
  assert.ok(badgeRosette("aaab").flatMap((ring) => ring.path.match(/-?\d+\.\d/g) ?? []).every((at) => Math.abs(Number(at)) <= 100), "it never leaves its box");
  const refused = drawSheet("BadgeNotice", { body: "Withdrawn.", title: "This badge was withdrawn", tone: "refused" });
  assert.ok(!/Verified by|Awarded to|<dl|<svg/.test(refused), "a refused badge never wears the certificate");
  for (const frame of ["badge-frame", "badge-frame-a4"]) {
    assert.doesNotMatch(readFileSync(`public/brand/${frame}.svg`, "utf8"), /<text|font-family/, "the frame's small lettering is drawn as shapes: Chrome left it out as text on the owner's own screen");
  }
  const page = readFileSync("app/badges/[id]/page.tsx", "utf8");
  assert.ok(page.indexOf("verifyBadgeJwt(badge.jwt") < page.indexOf("<BadgeCertificate"), "the signature is checked before the certificate is drawn");
}
