import assert from "node:assert/strict";

import { existsSync, readFileSync } from "node:fs";

import {
  employeePortalNavigationSections,
  getNavigationSections,
  recruitmentHiringPageItems,
  type NavigationSection,
} from "../src/config/system-navigation.ts";
import {
  getSections,
  navigationItemVisible,
  type PermissionLookup,
} from "../src/lib/navigation/active-path.ts";
import {
  createAccessContext,
  permissionActions,
  permissionMatrix,
  permissionResources,
  phoenixRoles,
  resolveNavigationMode,
  type PhoenixRole,
} from "../src/lib/auth/permissions.ts";

/**
 * Every tool on the Recruitment & Hiring hub must be reachable by the seat that works it.
 *
 * THIS FILE'S PREMISE INVERTED ON 2026-08-28, on purpose, and the previous version said so in
 * as many words: "If this flips, Talent Acquisition reaches the admin hub directly and the mirrors
 * below become redundant rather than load-bearing. Deliberately pinned so that move is a decision
 * someone makes on purpose, having read this file, rather than a side effect of editing a role set."
 * It has been read, and it was a decision: the owner replaced the single Talent Acquisition seat
 * with two HR seats and placed both on the ADMIN shell.
 *
 * What the old invariant protected, and why it is gone. Talent Acquisition sat in
 * portalShellRoles, so resolveNavigationMode put her in the portal shell, and
 * app/(admin)/layout.tsx redirects portal-mode users out of the ENTIRE (admin) route group before
 * any page in it renders. The hub was therefore Super-Admin-only in practice however its `roles`
 * read — and nothing failed, because the config naming her was true config and the redirect was
 * somewhere else. Seven portal mirrors existed solely to route around that. Inbound Intake Health
 * was the expensive proof: it shipped with no mirror and was unreachable by the only role that
 * worked it, while carrying the retry action for dead-lettered inbound CVs — real applicants who
 * were silently never entered.
 *
 * The recruiting seat is an admin-shell role, so she reaches every card directly and the mirrors are dead
 * surface rather than the route in. The invariant that replaces it is the same question asked of
 * the new shell: does the seat that owns each tool have a way to open it? Checked three ways,
 * because any one alone is passable while the tool stays unreachable:
 *   1. the seat lands in the admin shell at all (the old failure, in its new form),
 *   2. the hub button is in HER rendered sidebar — not merely in the config,
 *   3. every card's page file exists and she clears both of its gates.
 *
 * Reachability from the OTHER direction — a grant offered with no link to reach it — is
 * every-offered-link-opens.test.ts. Neither test subsumes the other.
 */

/** Where each hub href resolves on disk, inside the (admin) route group. */
function adminPageFileFor(href: string): string {
  return `app/(admin)${href}/page.tsx`;
}

/**
 * The seat that owns recruiting. hr-functions.ts: the `recruiting` function, the Talent Acquisition
 * seat only — HR Advisory held it until "move recruiting off the HR Business Partner" (owner, 2026-10-08).
 */
const RECRUITING_SEAT = "HR Resourcing" satisfies PhoenixRole;

/**
 * The seven portal mirrors, orphaned by the shell move. Listed rather than deleted because the
 * pages are still on disk and a stale list is how the previous defect started: the map here and
 * the hub drifted apart with nothing comparing them. Phase 2 gives these tools an /hr home and
 * these files go with it. Until then the assertion below is that they are reachable by NOBODY —
 * which is correct but must stay deliberate, not become a surprise.
 */
const ORPHANED_PORTAL_MIRRORS: readonly string[] = [
  "/employee-portals/recruitment",
  "/employee-portals/cv-database",
  "/employee-portals/hiring-documents",
  "/employee-portals/hiring-pack",
  "/employee-portals/offers",
  "/employee-portals/intake-health",
  "/employee-portals/contact-review",
];

function lookupForRole(role: PhoenixRole): PermissionLookup {
  const rolePermissions = permissionMatrix[role];
  const lookup: PermissionLookup = {};
  for (const resource of permissionResources) {
    for (const action of permissionActions) {
      lookup[`${resource}:${action}`] = rolePermissions[resource]?.includes(action) ?? false;
    }
  }
  return lookup;
}

function bandsFor(role: PhoenixRole): string[] {
  return getSections(getNavigationSections("admin"), "admin", lookupForRole(role), role).map(
    (section) => section.id,
  );
}

function hrefsFor(role: PhoenixRole, mode: "admin" | "employee-portal"): Set<string> {
  const catalog =
    mode === "employee-portal"
      ? (employeePortalNavigationSections as readonly NavigationSection[])
      : getNavigationSections(mode);
  const sections = getSections(catalog, mode, lookupForRole(role), role);
  return new Set(sections.flatMap((section) => section.items.map((item) => item.href)));
}

/** Exactly what the hub page itself renders for a role — same two gates, no replica. */
/**
 * The hub page's OWN filter — `navigationItemVisible`, the very function it calls — never a
 * reimplementation. Until 2026-10-08 this called the three helpers inside it by hand, and missed the
 * owner's per-seat page fences the day the recruiting seat became one that carries them.
 *
 * This used to hand-write the rule, and it drifted from the page on the one detail that decides
 * every actionless clause: `permissionAllowed` resolves `{ resource: X }` to **X:read**, while the
 * copy here accepted ANY action on X. For every seat that holds a resource read-first the two agree,
 * which is why it sat unnoticed — it took a seat granted `vacancies:create` and NOT `vacancies:read`
 * (HR Operations, so she can record a resignation) to separate them, and then this file failed on a
 * CV Database card that app/(admin)/admin/recruitment-hiring/page.tsx would never have rendered.
 *
 * A test that models a gate instead of calling it can only ever be as right as the day it was
 * written. That page says the same thing about itself two comments up: "the pair is what drifted".
 */
function hubCardsFor(role: PhoenixRole) {
  const lookup = lookupForRole(role);
  return recruitmentHiringPageItems.filter((item) => navigationItemVisible(item, lookup, role));
}

export function runRecruitmentHubPortalCoverageTests() {
  // ── 1. The premise, restated for the new shell ──────────────────────────────────────────────
  // If THIS flips, the whole file is wrong again and the portal mirrors above become load-bearing
  // once more. Pinned for the same reason the old one was.
  assert.equal(
    resolveNavigationMode(createAccessContext({ hrId: "HRBP-1", role: RECRUITING_SEAT })),
    "admin",
    `${RECRUITING_SEAT} is an admin-shell role (owner's blueprint, 2026-10-08) — she reaches the ` +
      "(admin) route group directly, which is what makes the seven portal mirrors redundant",
  );

  // ── 2. HEADLINE: every card she owns is a ROW in her rendered sidebar ───────────────────────
  //
  // This asserted the /admin/recruitment-hiring BUTTON until 2026-09-05, when the owner removed
  // every rail row that opens a page of modules. The button is now in nobody's sidebar, so that
  // assertion could only fail — and deleting it would have dropped the one check that she has a way
  // in at all, which is the entire premise of this file.
  //
  // The promotion put the hub's cards on her rail under its heading, so the question can be asked
  // directly and it is strictly stronger than the button was: not "can she open the hub" but "is
  // every card she owns a row she can click". Break the fix — drop the band's gate so it renders for
  // a seat holding none of the cards, or narrow a card past her grants — and this is what fires.
  const advisoryHrefs = hrefsFor(RECRUITING_SEAT, "admin");
  const cards = hubCardsFor(RECRUITING_SEAT);
  assert.ok(
    bandsFor(RECRUITING_SEAT).includes("hub-recruitment-hiring"),
    `${RECRUITING_SEAT} must still have the Recruitment & Hiring band on her rail — it is what the ` +
      "hub button became, and with no band there is no way to reach the tools, which is exactly the " +
      "2026-08-25 defect in its post-promotion form.",
  );
  for (const card of cards) {
    assert.ok(
      advisoryHrefs.has(card.href),
      `"${card.label}" (${card.href}) is offered to ${RECRUITING_SEAT} on the hub page but is not a ` +
        "row on her rail — the promotion is supposed to have moved the cards onto it, so a card the " +
        "rail drops is reachable only by typed URL",
    );
  }

  // ── 3. Every card she owns opens ────────────────────────────────────────────────────────────
  // By name since 2026-12-31, when the owner opened HR Forms to the seat. The same key clears Business
  // Cards, which she already had; Hiring Documents rides on it too and stays fenced off her.
  assert.deepEqual(
    cards.map((card) => card.href).sort(),
    ["/business-cards", "/hiring-pack", "/offers", "/recruitment", "/recruitment/whatsapp-replies"],
    "the hub's cards for the Talent Acquisition seat. The CV Database, Inbound Intake Health, Missing " +
      "Contact Details and Hiring Documents are fenced off her. If this list moves, decide the " +
      "reachability of the new one in the same change.",
  );
  for (const card of cards) {
    assert.ok(
      existsSync(adminPageFileFor(card.href)),
      `"${card.label}" is offered to ${RECRUITING_SEAT} on the hub but ${adminPageFileFor(card.href)} ` +
        "does not exist — the card opens nothing",
    );
  }

  // ── 4. The other bundle must NOT get an empty hub ───────────────────────────────────────────
  // HR Operations holds no recruitment, candidates, vacancies or offers grant, so every card
  // filters out for her. A roles-only sidebar entry would still show her the button, opening a hub
  // with nothing in it — the defect already recorded for SFE Manager and Finance Manager on People
  // Management, which is why the entry carries a permission clause as well as a role list.
  // She clears the two cards gated on employee_documents — Hiring Documents and HR Forms
  // — because people_records grants her that resource: hiring paperwork is genuinely shared work,
  // not recruiting. She clears NONE of the five gated on recruitment / candidates / offers, which
  // is the separation that matters. Named individually rather than counted, so a recruiting card
  // leaking to her fails with the card in the message.
  //
  // ON 2026-09-01 this assertion earned its keep. The owner asked for the Vacancies Report in her
  // sidebar, which needs vacancies:read — and CV Database was gated on that same resource, so the
  // list came back with '/cv-database' in it. Shown the leak, he answered "block the cv database
  // for her too", and the CV Database moved to `recruitment:read`, the resource it always should
  // have carried: it opens the candidate pool. So the separation is held by grants again, and it is
  // held on the PAGE, not merely in this catalogue — an excludedRoles entry was tried first and
  // rejected, because hiding a card leaves the URL open. tests/cv-database-recruiting-boundary.test.ts
  // pins that half.
  const opsCards = hubCardsFor("HR Operations").map((c) => c.href).sort();
  assert.deepEqual(
    opsCards,
    ["/business-cards", "/hiring-documents", "/hiring-pack"],
    "HR Operations may clear only the shared employee-paperwork cards (Business Cards, Hiring Documents, HR Forms), never a recruiting one",
  );
  // HR Advisory: "move recruiting off the HR Business Partner", then the same evening "no more HR
  // business partner" (owner, 2026-10-08). The retired key clears no card on this hub and is offered
  // no Recruitment & Hiring band — its hiring paperwork is the Super Admin's now.
  assert.deepEqual(
    hubCardsFor("HR Advisory").map((c) => c.href).sort(),
    [],
    "the retired HR Business Partner key clears a card on the recruitment hub",
  );
  assert.ok(
    !bandsFor("HR Advisory").includes("hub-recruitment-hiring"),
    "the retired HR Business Partner key must not be offered a Recruitment & Hiring band",
  );
  // …and those two are currently reachable ONLY from a hub she is not offered, so the grant is
  // real and the route to it is not. That is the granted-but-unreachable shape every-offered-link
  // -opens.test.ts cannot see (it walks links, and there is no link), and it is an input to Phase
  // 2: the /hr namespace must give these two an entry in HER navigation. Asserted so the gap stays
  // visible rather than being discovered by the new hire on her first day.
  assert.ok(
    !hrefsFor("HR Operations", "admin").has("/hiring-documents"),
    "if this starts failing, HR Operations has been given her own route to Hiring Documents — " +
      "delete this assertion, it has done its job",
  );
  // The band, not the button: the hub row she was refused is gone from every rail, so naming it here
  // would pass for any config at all. What replaces it is the band the promotion created — and the
  // reason it stays refused is a section-level gate carrying the old hub row's own permission
  // clause. Without it the promotion would have handed her Hiring Documents and HR Forms as rail
  // rows, which is a WIDENING: she holds employee_documents, so both cards pass their own gate, and
  // only the hub row's recruitment clause ever kept them off her sidebar.
  assert.ok(
    !bandsFor("HR Operations").includes("hub-recruitment-hiring"),
    "HR Operations must not be offered a Recruitment & Hiring band — she clears no recruiting card, " +
      "so the band would be two paperwork rows under a recruiting heading she has no business in",
  );

  // ── 5. The orphaned mirrors are reachable by NOBODY, and stay deliberate ────────────────────
  // Their only holder was the portal-shell seat that no longer exists. Asserted across every role
  // rather than the obvious two, because the failure this guards against is a mirror quietly
  // becoming visible to some unrelated portal role after a permission change.
  const portalSource = readFileSync("src/components/employee-portal/employee-portal-layout.tsx", "utf8");
  for (const mirror of ORPHANED_PORTAL_MIRRORS) {
    for (const role of phoenixRoles) {
      assert.ok(
        !hrefsFor(role, "employee-portal").has(mirror),
        `${mirror} is an orphaned portal mirror of an admin-shell tool, but it is offered to ` +
          `${role} in the portal sidebar. Either that role should not see it, or the tool has a ` +
          "portal owner again and this list is stale.",
      );
    }
    assert.ok(
      existsSync(`app${mirror}/page.tsx`),
      `${mirror} is listed as an orphaned mirror but its page file is gone — drop it from ` +
        "ORPHANED_PORTAL_MIRRORS in the same change that deletes the page",
    );
  }
  // The NAV half of the cleanup is done: the portal layout no longer renders a row for any of
  // them. It had to be, and not as tidiness — the layout is a SECOND sidebar builder, separate
  // from the catalog in system-navigation.ts, so removing the catalog sections left it still
  // emitting thirteen rows behind flags that can never be true again. employee-portal-nav-catalog
  // -sync (M12) is what compares the two and refused. What remains for Phase 2 is the page files.
  for (const mirror of ORPHANED_PORTAL_MIRRORS) {
    assert.ok(
      !portalSource.includes(`"${mirror}"`),
      `${mirror} is back in the portal layout. Either a portal role owns this tool again — in ` +
        "which case it needs a catalog entry too, or M12 fails — or the row is dead and should go.",
    );
  }

  // ── 6. The removed tools must stay removed, on BOTH surfaces ────────────────────────────────
  // The owner's ruling, 2026-08-15. Each of these had an admin page and a portal twin, and each
  // twin was wired into three separate places; a partial revert would leave a card or a sidebar row
  // pointing at a page that no longer exists.
  const hubHrefs = new Set<string>(recruitmentHiringPageItems.map((item) => item.href));
  for (const gone of ["cv-review-queue", "cv-extraction-analytics", "cv-field-settings"]) {
    assert.ok(!hubHrefs.has(`/${gone}`), `/${gone} was removed on the owner's ruling — it must not reappear on the hub`);
    assert.ok(
      !existsSync(`app/employee-portals/${gone}/page.tsx`),
      `app/employee-portals/${gone}/page.tsx was removed on the owner's ruling — a restored page has no navigation entry to reach it`,
    );
    assert.ok(
      !portalSource.includes(`/employee-portals/${gone}`),
      `${gone} is still listed in the rendered portal sidebar, so a portal role gets a row that opens nothing`,
    );
  }
}
