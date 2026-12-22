import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

import { candidateRegionCodes, candidateRegionForGovernorate, candidateRegionLabels } from "../src/lib/recruitment/candidate-region.ts";
import { REGION_GOVERNORATES, jobPostPlaces } from "../src/lib/recruitment/job-posts/places.ts";
import { placeAliases } from "../src/lib/geo/egypt-locations.ts";
import { layerEdits, readPictureEdit, writeBack } from "../src/lib/recruitment/job-posts/picture-edit.ts";
import {
  JOB_POST_ASSET_FILES,
  JOB_POST_MAX_AREAS,
  JOB_POST_MAX_EDITS,
  JOB_POST_TEMPLATES,
  applyTextEdits,
  jobPostFileStem,
  jobPostForArea,
  postLocation,
  renderJobPostHtml,
  type JobPostAssets,
  type JobPostContent,
} from "../src/lib/recruitment/job-posts/templates.ts";
import {
  JOB_POST_MAX_LINES,
  coerceAreas,
  coerceTextEdits,
  coerceTitleDraft,
  contentFromDraft,
  postRequestViolations,
  titleDraftViolations,
} from "../src/lib/recruitment/job-posts/titles.ts";

/**
 * JOB POSTS — the templates and the rules a post obeys (owner, 2026-10-15).
 *
 * The pictures are drawn from one pure function, so what is pinned here is the HTML every template
 * emits: that every word the person typed reaches the page, that nothing they typed can become
 * markup, that an area picture names its own area and no other, and that the line is printed only
 * when it was chosen.
 */

const ASSETS: JobPostAssets = { fontRegular: "data:font/ttf;base64,AA==", fontBold: "data:font/ttf;base64,AA==", logo: "data:image/png;base64,LIGHT", logoOnDark: "data:image/svg+xml;base64,DARK", logoOnBlue: "data:image/svg+xml;base64,BLUE", arabic: "data:image/png;base64,ARABIC", inter: "data:font/woff2;base64,AA==", serif: "data:font/woff2;base64,AA==", serifItalic: "data:font/woff2;base64,AA==", connectome: "data:image/svg+xml;base64,NETWORK", packForte: "data:image/webp;base64,FORTE", packIntens: "data:image/webp;base64,INTENS" };

const AREAS = ["Heliopolis", "Nasr City", "Cairo East 1"];

function post(over: Partial<JobPostContent> = {}): JobPostContent {
  return {
    title: "Medical Representative",
    department: "Sales",
    headline: null,
    reportsTo: "District Manager",
    employment: "Full-time",
    location: "Sheraton, Cairo",
    duties: [
      { lead: "Visit", rest: "your doctors every week" },
      { lead: "Report", rest: "calls the same day" },
    ],
    needs: [
      { lead: "Pharmacy", rest: "or science degree" },
      { lead: "Driving", rest: "licence" },
    ],
    areas: [],
    line: null,
    menuName: "Medical Representative",
    whatsapp: "01159888247",
    careers: "satopharma.com/careers",
    ...over,
  };
}

function applyBands(html: string): number {
  return html.split("Send your CV on WhatsApp").length - 1;
}

export function runRecruitmentJobPostsTests() {
  const occurrences = (haystack: string, needle: string) => haystack.split(needle).length - 1;
  // ── Every template carries every word ──────────────────────────────────────────────────────────
  assert.equal(JOB_POST_TEMPLATES.length, 10, "the five approved templates, Brand Brief (2026-10-16), and his four hand-made hiring posts (2026-12-22)");

  // Brand Brief prints the title row's headline as its KEY MESSAGE — and nothing at all when there is none.
  const brief = renderJobPostHtml(post({ headline: "Own the brand.\nLead the launch." }), "brand-brief", ASSETS);
  assert.ok(brief.includes('<div class="k">Key message</div><p><span>Own the brand.</span><span class="l2">Lead the launch.</span></p>'), "brand-brief: the headline's two lines are the key message");
  assert.ok(!renderJobPostHtml(post(), "brand-brief", ASSETS).includes("Key message"), "brand-brief: no headline, no key message — a template never invents copy");
  assert.ok(brief.includes('<div class="abname">01 &mdash; Medical Representative</div>'), "brand-brief: the artboard carries the job title as its name");

  for (const { key } of JOB_POST_TEMPLATES) {
    const html = renderJobPostHtml(post({ areas: AREAS }), key, ASSETS);
    assert.ok(html.includes("Medical"), `${key}: the job title is on the page`);
    for (const word of ["Visit", "your doctors every week", "Report", "calls the same day"]) {
      assert.ok(html.includes(word), `${key}: duty text "${word}" is on the page`);
    }
    for (const word of ["Pharmacy", "or science degree", "Driving", "licence"]) {
      assert.ok(html.includes(word), `${key}: need text "${word}" is on the page`);
    }
    for (const area of AREAS) assert.ok(html.includes(area), `${key}: area "${area}" is on the page`);
    assert.equal(applyBands(html), 1, `${key}: the apply band appears exactly once`);
    assert.ok(html.includes("011 5988 8247"), `${key}: the WhatsApp number prints in its spaced form`);
    assert.ok(html.includes("and your area"), `${key}: a multi-area post asks for the area`);
  }

  // ── A per-area picture names its own area and no other ─────────────────────────────────────────
  const all = post({ areas: AREAS });
  for (const { key } of JOB_POST_TEMPLATES) {
    for (const area of AREAS) {
      const html = renderJobPostHtml(jobPostForArea(all, area), key, ASSETS);
      assert.ok(html.includes(area), `${key}: the ${area} picture names ${area}`);
      for (const other of AREAS.filter((name) => name !== area)) {
        assert.ok(!html.includes(other), `${key}: the ${area} picture must not name ${other}`);
      }
      assert.ok(!html.includes("and your area"), `${key}: a one-area picture does not ask for the area`);
      // 🔴 The area is a BAND on every design, not just the Location fact (owner, 2026-10-16: "the area
      // or region we are hiring in must be clear obvious clear"). The per-area picture is the one that
      // goes out, so this is the case that must shout — and the fact must NOT repeat it above the band.
      assert.ok(html.includes(`<div class="areas one `), `${key}: a one-area picture carries the area band`);
      assert.ok(html.includes("<s></s>Hiring in</div>") && !html.includes("Hiring in 1 area"), `${key}: the band reads "Hiring in", with no count for one area`);
      assert.equal(occurrences(html, `>${area}<`), 1, `${key}: the ${area} picture names ${area} ONCE — the band, never also the Location fact`);
    }
  }
  assert.deepEqual(all.areas, AREAS, "narrowing to one area leaves the source post untouched");

  // 🔴 A POST THAT NAMES AREAS PRINTS THEIR GOVERNORATE, NEVER THE LOCATION SAVED ON THE TITLE (owner,
  // 23 Dec 2026). The Medical Representative title was saved for Haram-Faisal, and every rep post said so.
  const saved = { location: "Haram-Faisal" };
  const at = (areas: string[], noun: "area" | "region" = "area") => postLocation({ ...saved, areas, places: jobPostPlaces(areas, noun) });
  assert.equal(at(["Dakahlia 3"]), "Dakahlia");
  assert.equal(at(["Down town"]), "Cairo", "his ruling of 12 Sep 2026");
  assert.equal(at(["Giza - Giza Centers"]), "Giza");
  assert.equal(at(["Alex West"]), "Alexandria");
  assert.equal(at(["Kafr El-Sheikh 1"]), "Kafr El-Sheikh");
  assert.equal(at(["Port said - Domiat"]), "Port Said & Damietta", "one area in two governorates names both");
  assert.equal(at(["Suez"]), "Suez, Egypt", "never the area's own name alone, right above the band that carries it");
  assert.equal(at(["Heliopolis", "Nasr City", "Haram - Faisal"]), "Cairo & Giza", "each governorate once");
  assert.equal(at(["Cairo"], "region"), "Cairo, Egypt");
  assert.equal(at(["Delta (2)"], "region"), "Dakahlia, Damietta & Port Said");
  assert.equal(at(["Delta (3)"], "region"), "Qalyubia, Sharqia, Ismailia & Suez");
  assert.equal(at(["Others"], "region"), "Field-based, Egypt", "a region nobody can place");
  assert.equal(at(["Suez", "Alex West", "Sohag1", "Qena 1", "Fayoum"]), "Field-based, Egypt", "five governorates are not a place");
  assert.equal(at(["Suez", "Atlantis"]), "Field-based, Egypt", "one unknown area never leaves half an answer");
  assert.equal(at([]), "Haram-Faisal", "no area chosen -> the title's own location");
  for (const { key } of JOB_POST_TEMPLATES) {
    const areas = ["Suez", "Alex West"];
    const both = post({ ...saved, areas, places: jobPostPlaces(areas, "area") });
    const one = renderJobPostHtml(jobPostForArea(both, "Suez"), key, ASSETS);
    assert.ok(one.includes("Suez, Egypt") && !one.includes("Haram-Faisal"), `${key}: the Suez picture says Suez, Egypt`);
    assert.equal(occurrences(one, ">Suez<"), 1, `${key}: the area itself is still named once, in the band`);
    const together = renderJobPostHtml(both, key, ASSETS);
    assert.ok(together.includes("Suez &amp; Alexandria") && !together.includes("Haram-Faisal"), `${key}: the all-areas picture names both governorates`);
  }
  // 🔴 TWO AREAS ARE PRINTED IN PLAIN WORDS (owner, 23 Dec 2026: "Fix the two names"). The post still carries
  // the list's own spelling, because the governorates are looked up by it.
  for (const { key } of JOB_POST_TEMPLATES) {
    const areas = ["Down town", "Giza - Giza Centers"];
    const both = post({ ...saved, areas, places: jobPostPlaces(areas, "area") });
    const downtown = renderJobPostHtml(jobPostForArea(both, "Down town"), key, ASSETS);
    assert.equal(occurrences(downtown, ">Downtown<"), 1, `${key}: the band says Downtown`);
    assert.ok(!/down town/i.test(downtown) && downtown.includes("Cairo"), `${key}: never the list's spelling, and still placed in Cairo`);
    const together = renderJobPostHtml(both, key, ASSETS);
    assert.ok(together.includes(">Downtown<") && together.includes(">Giza Centers<"), `${key}: the all-areas picture prints both names`);
    assert.ok(!together.includes("Giza - Giza"), `${key}: Giza is said once`);
  }
  // The region list is written in reading order, and holds exactly the governorates each region holds.
  for (const code of candidateRegionCodes) {
    const held = REGION_GOVERNORATES[code];
    if (!held) {
      assert.equal(candidateRegionLabels[code], "Others", "only the scattered region has no list");
      continue;
    }
    const mapped = placeAliases.map((entry) => entry.label).filter((label) => candidateRegionForGovernorate(label) === code);
    assert.deepEqual([...held].sort(), mapped.sort(), `${candidateRegionLabels[code]}: the post's governorates are the region's`);
  }
  // Both routes draw with the places, so a download can never go back to the title's location.
  for (const route of ["render", "publish"]) {
    const source = readFileSync(new URL(`../app/api/recruitment/job-posts/${route}/route.ts`, import.meta.url), "utf8");
    assert.ok(source.includes("places: jobPostPlaces(areas, areaNoun)"), `the ${route} route draws with the areas' governorates`);
  }

  // No areas at all: the plain location fact, and no area block.
  const noAreas = renderJobPostHtml(post(), "executive", ASSETS);
  assert.ok(noAreas.includes("Sheraton, Cairo"), "no area chosen -> the location fact is printed");
  assert.ok(!noAreas.includes("Hiring in") && !noAreas.includes('class="areas'), "no area chosen -> no area band");

  // 🔴 A MULTI-AREA POST SHOUTS ITS AREAS TOO (owner, 2026-10-16: "the area or region should clear
  // obvious"). The band shipped earlier that day set ONE area at 28px but left two or more at body
  // size, so the three-area District Sales Manager post whispered. The size is tiered by COUNT, so
  // the common case is loud and a full twelve still fits the picture.
  const tiers: Array<[number, string]> = [[1, "areas one "], [3, "areas few "], [6, "areas some "], [12, "areas "]];
  for (const [count, cls] of tiers) {
    const many = Array.from({ length: count }, (_, i) => `Area ${i + 1}`);
    const html = renderJobPostHtml(post({ areas: many }), "executive", ASSETS);
    assert.ok(html.includes(`<div class="${cls}`), `${count} areas -> the band carries "${cls.trim()}"`);
  }
  const fewCss = renderJobPostHtml(post({ areas: ["A", "B", "C"] }), "executive", ASSETS);
  assert.ok(/\.areas\.few \.al span \{[^}]*font-size: 25px/.test(fewCss), "two to four areas are set at 25px, not body size");
  assert.ok(/\.areas\.few \.al span \{[^}]*inset 0 0 0 2px/.test(fewCss), "and carry the heavy frame the one-area band uses");

  // 🔴 A POST NAMES AREAS OR WHOLE REGIONS (owner, 2026-10-16: "also add regions for district
  // managers") — a district manager runs a district, so his post names the region, and the band and
  // the WhatsApp line must say "region", never "area".
  const byRegion = renderJobPostHtml(post({ areaNoun: "region", areas: ["Delta", "Upper Egypt", "Alexandria"] }), "executive", ASSETS);
  assert.ok(byRegion.includes("Hiring in 3 regions"), 'a region post reads "Hiring in 3 regions"');
  assert.ok(byRegion.includes("and your region") && !byRegion.includes("and your area"), "and asks the applicant for their region");
  const byArea = renderJobPostHtml(post({ areas: ["Tanta", "Banha", "Zagazig"] }), "executive", ASSETS);
  assert.ok(byArea.includes("Hiring in 3 areas") && byArea.includes("and your area"), 'the default is still "areas" — an older caller is unchanged');
  assert.equal(
    contentFromDraft({ ...coerceTitleDraft({ title: "District Sales Manager", department: "Sales", duties: [{ lead: "x", rest: "" }], needs: [{ lead: "y", rest: "" }] }) }, { areaNoun: "nonsense" as never, areas: [], line: null }, { careers: "c", whatsapp: "w" }).areaNoun,
    "area",
    "anything but the literal \"region\" reads as an area, so a bad request never invents a third noun",
  );

  // ── The line prints only when it was chosen ────────────────────────────────────────────────────
  for (const { key } of JOB_POST_TEMPLATES) {
    const without = renderJobPostHtml(post(), key, ASSETS);
    for (const name of ["CNS", "Anti Infective", "Pedia"]) {
      assert.ok(!without.includes(name), `${key}: no line chosen -> "${name}" is nowhere on the page`);
    }
    const withLine = renderJobPostHtml(post({ line: "Anti Infective" }), key, ASSETS);
    assert.ok(withLine.includes("Anti Infective"), `${key}: a chosen line is printed`);
  }

  // ── Nothing typed becomes markup ───────────────────────────────────────────────────────────────
  const hostile = post({
    title: "Rep <img src=x onerror=alert(1)>",
    duties: [{ lead: "<script>alert(1)</script>", rest: "<b>bold</b> & more" }],
    needs: [{ lead: 'Quote"', rest: "<i>x</i>" }],
    areas: ["<u>Nasr City</u>", "Heliopolis"],
    menuName: "<s>Rep</s>",
  });
  for (const { key } of JOB_POST_TEMPLATES) {
    const html = renderJobPostHtml(hostile, key, ASSETS);
    assert.ok(!html.includes("<script>alert(1)"), `${key}: a <script> typed in a duty is not emitted as a tag`);
    assert.ok(!html.includes("<img src=x"), `${key}: markup typed in the title is not emitted as a tag`);
    assert.ok(!html.includes("<u>Nasr City"), `${key}: markup typed in an area is not emitted as a tag`);
    assert.ok(!html.includes("<s>Rep</s>"), `${key}: markup typed in the WhatsApp choice is not emitted as a tag`);
    assert.ok(!html.includes("<i>x</i>"), `${key}: markup typed in a need is not emitted as a tag`);
    assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"), `${key}: the duty text shows, escaped`);
  }

  // ── File names ─────────────────────────────────────────────────────────────────────────────────
  assert.equal(jobPostFileStem({ title: "Medical Representative" }), "medical-representative");
  assert.equal(jobPostFileStem({ title: "Medical Representative" }, "Cairo East 1"), "medical-representative-cairo-east-1");
  assert.equal(jobPostFileStem({ title: "Medical Representative" }, "Down town"), "medical-representative-downtown");
  assert.equal(jobPostFileStem({ title: "Medical Representative" }, "Giza - Giza Centers"), "medical-representative-giza-centers");
  assert.equal(jobPostFileStem({ title: "///" }), "job-post", "a title with nothing usable still gets a name");

  // ── The rules a title and a post obey ──────────────────────────────────────────────────────────
  const good = coerceTitleDraft({
    title: "  Medical Representative ",
    duties: [{ lead: "Visit", rest: "doctors" }, { lead: "", rest: "" }],
    needs: [{ lead: "Degree", rest: "" }],
  });
  assert.equal(good.title, "Medical Representative", "the title is trimmed");
  assert.equal(good.duties.length, 1, "an empty editor row is not a duty");
  assert.equal(good.employment, "Full-time", "employment defaults");
  assert.equal(good.location, "Sheraton, Cairo", "location defaults");
  assert.deepEqual(titleDraftViolations(good), [], "a complete title saves");

  assert.ok(titleDraftViolations({ ...good, title: "" }).some((m) => /name/i.test(m)), "a title needs a name");
  assert.ok(titleDraftViolations({ ...good, needs: [] }).some((m) => /need/i.test(m)), "a title needs at least one requirement");
  const tooMany = Array.from({ length: JOB_POST_MAX_LINES + 1 }, (_, i) => ({ lead: `L${i}`, rest: "x" }));
  assert.ok(titleDraftViolations({ ...good, duties: tooMany }).length > 0, `more than ${JOB_POST_MAX_LINES} duties is refused`);
  assert.ok(titleDraftViolations({ ...good, needs: [{ lead: "", rest: "text" }] }).length > 0, "a line with no bold opening is refused");

  assert.deepEqual(coerceAreas([" Heliopolis ", "heliopolis", "", "Nasr City", 7]), ["Heliopolis", "Nasr City", "7"], "areas are trimmed and de-duplicated");
  assert.deepEqual(coerceAreas("Heliopolis"), [], "a non-array reads as no areas, never a crash");

  assert.deepEqual(postRequestViolations({ draft: good, areas: AREAS, line: null, template: "executive" }), []);
  assert.ok(postRequestViolations({ draft: good, areas: AREAS, line: null, template: "comic-sans" }).length > 0, "an unknown template is refused");
  const crowd = Array.from({ length: JOB_POST_MAX_AREAS + 1 }, (_, i) => `Area ${i}`);
  assert.ok(postRequestViolations({ draft: good, areas: crowd, line: null, template: "split" }).length > 0, "too many areas is refused");

  // The apply details are the server's, never the request's.
  const content = contentFromDraft(
    coerceTitleDraft({ title: "Rep", needs: [{ lead: "A", rest: "" }], whatsapp: "01000000000", careers: "evil.example" }),
    { areas: [], line: null },
    { whatsapp: "01159888247", careers: "satopharma.com/careers" },
  );
  assert.equal(content.whatsapp, "01159888247", "a request cannot print another WhatsApp number");
  assert.equal(content.careers, "satopharma.com/careers", "a request cannot print another careers address");
  assert.equal(content.menuName, "Rep", "the WhatsApp choice defaults to the job title");

  // ── The field-force titles are seeded with their wording READY (owner, 2026-10-16) ─────────────
  // Choosing a title fills both lists from its row, so a title that is not in the database has no
  // wording to load. Each seeded block is parsed back out of the migration and must save as written.
  const seed = readFileSync(new URL("../supabase/migrations/20261016005009_ats_job_post_titles_field_force_seed.sql", import.meta.url), "utf8");
  const blocks = seed.split("insert into public.ats_job_post_titles").slice(1);
  assert.equal(blocks.length, 3, "the migration seeds exactly the three field-force titles");
  const seeded = new Map<string, { duties: number; needs: number; menu: string }>();
  for (const block of blocks) {
    const title = /values \(\s*'([^']+)'/.exec(block)?.[1] ?? "";
    const [duties, needs] = [...block.matchAll(/'(\[[\s\S]*?\])'::jsonb/g)].map((m) => JSON.parse(m[1]!.replace(/''/g, "'")) as unknown);
    const menu = /,\s*'([^']+)'\s*\)\s*on conflict/.exec(block)?.[1] ?? "";
    const parsed = coerceTitleDraft({ title, department: "Sales", duties, needs, menuName: menu });
    assert.deepEqual(titleDraftViolations(parsed), [], `${title}: the seeded wording saves as written`);
    assert.equal(parsed.duties.length, (duties as unknown[]).length, `${title}: no seeded duty is dropped on the way in`);
    assert.equal(parsed.needs.length, (needs as unknown[]).length, `${title}: no seeded requirement is dropped on the way in`);
    seeded.set(title, { duties: parsed.duties.length, needs: parsed.needs.length, menu });
  }
  assert.deepEqual([...seeded.keys()].sort(), ["District Sales Manager", "Medical Representative", "Product Manager"], "the three titles the owner asked for");
  assert.equal(seeded.get("District Sales Manager")?.menu, "District Manager", "the WhatsApp choice is the menu's own label, not the longer post title");
  for (const owners of [
    "Plan and complete weekly visits to doctors and pharmacies in your assigned area.",
    "Achieve monthly sales targets for each assigned product.",
    "Bachelor''s degree in Pharmacy, Vet, or Science.",
    "6 months to 2 years of experience in pharmaceutical sales.",
    "Ability to use CRM systems, mobile applications, and sales reports.",
    "Responsible, self-motivated, and committed to achieving targets.",
  ]) {
    assert.ok(seed.includes(owners), `Medical Representative keeps the owner's own wording (pasted 2026-10-16): ${owners}`);
  }
  for (const owners of [
    "Lead, motivate, and manage medical representatives across your region.",
    "Track individual results, identify gaps, and take corrective actions.",
    "Must be a resident of the district you will manage.",
    "Must own a car.",
    "Strong leadership, decision-making, and commitment to achieving targets.",
  ]) {
    assert.ok(seed.includes(owners), `District Sales Manager keeps the owner's own wording (pasted 2026-10-16): ${owners}`);
  }
  assert.equal(seeded.get("District Sales Manager")?.duties, 6, "all six District Sales Manager duties are kept");

  // The Product Manager's requirements are the owner's own too (pasted 2026-10-16): a later migration swaps
  // the seed's draft list for his seven lines, guarded so an edit made on the page is never overwritten.
  const pmNeeds = readFileSync(new URL("../supabase/migrations/20261016142455_job_post_product_manager_needs.sql", import.meta.url), "utf8");
  const [pmNew] = [...pmNeeds.matchAll(/'(\[[\s\S]*?\])'::jsonb/g)].map((m) => JSON.parse(m[1]!.replace(/''/g, "'")) as unknown);
  const pmParsed = coerceTitleDraft({ title: "Product Manager", department: "Marketing", duties: [{ lead: "x", rest: "" }], needs: pmNew });
  assert.deepEqual(titleDraftViolations(pmParsed), [], "the Product Manager's seven requirements save as written");
  assert.equal(pmParsed.needs.length, 7, "all seven of the owner's Product Manager requirements are kept");
  assert.ok(/needs = '\[[\s\S]*?Pharmacy, medicine, veterinary or science degree/.test(pmNeeds), "the update only fires while the requirements still hold the seed's draft");
  assert.ok(pmNeeds.includes("Greater Cairo resident") && pmNeeds.includes("Chest, ENT or Urology"), "residence and the specialities preference are in the list");

  // The owner then asked (2026-10-16) for the post tailored to marketers: a headline, six duties in a
  // marketer's own words, his seven requirements tightened. Guarded on the text the two earlier migrations wrote.
  const pmCopy = readFileSync(new URL("../supabase/migrations/20261016143954_job_post_product_manager_marketer_copy.sql", import.meta.url), "utf8");
  const [copyDuties, copyNeeds] = [...pmCopy.matchAll(/'(\[[\s\S]*?\])'::jsonb/g)].map((m) => JSON.parse(m[1]!.replace(/''/g, "'")) as unknown);
  assert.ok(pmCopy.includes("headline = 'Own the brand.' || chr(10) || 'Lead the launch.'"), "the headline is two lines, split on a newline");
  const copyParsed = coerceTitleDraft({ title: "Product Manager", department: "Marketing", headline: "Own the brand.\nLead the launch.", duties: copyDuties, needs: copyNeeds });
  assert.deepEqual(titleDraftViolations(copyParsed), [], "the marketer copy saves as written — headline, six duties, seven requirements");
  assert.deepEqual([copyParsed.duties.length, copyParsed.needs.length], [6, 7], "six duties and all seven of the owner's requirements");
  assert.ok(copyParsed.needs.some((line) => line.lead === "Greater Cairo resident"), "the residence line stays \"Greater Cairo\", never plain Cairo (owner, 2026-10-16)");
  assert.ok(/headline is null[\s\S]*?Own your line''s marketing plan[\s\S]*?Preferably experience in Chest, ENT or Urology/.test(pmCopy), "the update only fires while the headline is empty and both lists still hold the earlier text");

  // Then (same day): "cairo resident is prefferable" — the residence line is a preference, still Greater Cairo.
  const pmResidence = readFileSync(new URL("../supabase/migrations/20261016145415_job_post_product_manager_residence_preferred.sql", import.meta.url), "utf8");
  const [residenceNeeds, residenceGuard] = [...pmResidence.matchAll(/'(\[[\s\S]*?\])'::jsonb/g)].map((m) => JSON.parse(m[1]!.replace(/''/g, "'")) as Array<{ lead: string; rest: string }>);
  assert.deepEqual(residenceNeeds!.find((line) => /Cairo/.test(line.lead)), { lead: "Greater Cairo resident", rest: "preferred" }, "the residence line reads \"Greater Cairo resident preferred\" — a preference, never plain Cairo");
  assert.deepEqual(residenceGuard, copyNeeds, "the residence update only fires while the requirements still hold the marketer copy's list");
  assert.equal(residenceNeeds!.length, 7, "all seven requirements are kept");

  // Then "nxt" (2026-10-16): the same wording rule reaches the three Sheraton office seats, whose seed
  // (20261015223405) spelled it "Cairo-based". It stays a REQUIREMENT there — those seats sit in the
  // office every working day — unlike the Product Manager's preference above.
  const officeSeats = readFileSync(new URL("../supabase/migrations/20261016155332_job_post_office_seats_greater_cairo_residence.sql", import.meta.url), "utf8");
  for (const seat of ["hr section head", "office coordinator", "talent acquisition specialist"]) {
    assert.ok(officeSeats.includes(`'${seat}'`), `the correction names the ${seat} seat`);
  }
  assert.ok(
    officeSeats.includes('\'{"lead": "Greater Cairo resident", "rest": "/ able to commute to Sheraton"}\'::jsonb'),
    'the office seats read "Greater Cairo resident / able to commute to Sheraton" — Greater Cairo, and still a requirement',
  );
  assert.ok(
    officeSeats.includes('t.needs @> \'[{"lead": "Cairo-based", "rest": "/ able to commute to Sheraton"}]\'::jsonb'),
    "it fires only while the line still reads exactly as the seed wrote it, so a requirement edited on the page is never overwritten",
  );

  // THE RATCHET: no migration written after that correction may put a plain "Cairo-based" requirement
  // back on a job post (owner: "no cairo residnece without great"). The earlier seeds legitimately
  // still contain it — they are precisely what the correction rewrites — so only later files are read.
  const migrationsDir = new URL("../supabase/migrations/", import.meta.url);
  const plainCairoAfter = readdirSync(migrationsDir)
    .filter((name) => name.endsWith(".sql") && name.slice(0, 14) > "20261016155332")
    .filter((name) => /"lead":\s*"Cairo-based"/.test(readFileSync(new URL(name, migrationsDir), "utf8").replace(/^[ \t]*--.*$/gm, "")));
  assert.deepEqual(plainCairoAfter, [], 'no migration after the correction writes a plain "Cairo-based" requirement — the residence line is always "Greater Cairo"');

  // ── The builder: choosing a title loads its words, and the page wears the shared premium look ──
  const page = readFileSync(new URL("../src/components/recruitment/job-post-builder.tsx", import.meta.url), "utf8");
  assert.ok(/const pick = [\s\S]*?load\(found\)/.test(page), "picking a saved title loads its duties and requirements at once");
  assert.ok(/const typeTitleName = [\s\S]*?isBlank\(draft\.duties\)[\s\S]*?load\(match\)/.test(page), "typing a saved title's name into an EMPTY new title loads it, and never replaces typed words");
  assert.ok(page.includes("adminPanelHeaderClassName"), "every panel opens with the shared dark header band");
  assert.ok(!/rounded-(full|lg|xl|2xl|3xl)/.test(page), "no rounded corners (square-edge rule)");
  assert.ok(page.includes('"Choose the department."'), "a post cannot silently inherit a department");

  // ── The preview frame must not be clamped by the admin shell ──────────────────────────────────
  // app/globals.css gives every iframe in .admin-shell max-width: 100%. The preview draws the post at
  // its true 1080px and scales it with a transform, so that clamp squeezes the page into the column
  // first and the scale shrinks it again — the right half of the post was cut off on 2026-10-15.
  const builder = readFileSync(new URL("../src/components/recruitment/job-post-builder.tsx", import.meta.url), "utf8");
  const frame = /<iframe[\s\S]*?\/>/.exec(builder)?.[0] ?? "";
  assert.ok(frame.includes('maxWidth: "none"'), "the preview iframe opts out of the admin shell's max-width: 100% clamp");
  assert.ok(frame.includes('maxHeight: "none"'), "the preview iframe opts out of any max-height clamp too");

  // ── A post that could not be fitted is refused, never drawn clipped (owner-approved 2026-10-16) ──
  // The layout pass reports whether it ran out of room; the server refuses such a post (422), and the
  // preview shows the same verdict, so the person sees it before pressing download.
  const drawn = renderJobPostHtml(post(), "executive", ASSETS);
  // Executive with a two-line headline: the title drops to a statement line under it. A fixed 326px hero
  // hid that line under the facts card overlapping the hero's foot (Product Manager, 2026-10-16).
  const headlined = renderJobPostHtml(post({ headline: "Own the brand.\nLead the launch." }), "executive", ASSETS);
  assert.ok(headlined.includes('<div class="statement"><i></i>Medical Representative</div>'), "a headlined Executive post still prints the title, as its statement line");
  assert.ok(headlined.includes(".hero { position: relative; min-height: 326px; padding-bottom: 66px;"), "the Executive hero grows with a two-line headline instead of hiding the title under the facts card");
  assert.ok(drawn.includes("const report = { titles: 0, k: 1, limited: false }"), "the layout report starts as not limited");
  assert.ok(drawn.includes("report.limited = true") && drawn.includes("if (k <= 0.6 || overflowing()) report.limited = true"), "running out of room (a title or the text at its floor, or anything still overflowing) marks the report limited");
  assert.ok(drawn.includes("window.parent.postMessage({ jobPostFit: report }"), "the sandboxed preview posts its fit to the page, the only way out of the frame");

  const render = readFileSync(new URL("../src/lib/recruitment/job-posts/render.ts", import.meta.url), "utf8");
  assert.ok(render.includes("if (report.limited !== false) throw new JobPostTooLongError"), "a limited layout is refused, not printed — and a report without the flag counts as limited");
  assert.equal(occurrences(render, "await load(page,"), 1, "a picture's page is loaded ONCE; the PNG and the PDF both come from that one fitted page");
  const shot = render.indexOf('emulateMediaType("screen")');
  assert.ok(shot > 0 && shot < render.indexOf("page.screenshot") && render.indexOf("page.screenshot") < render.indexOf('emulateMediaType("print")') && render.indexOf('emulateMediaType("print")') < render.indexOf("page.pdf("), "screen picture first, then print media for the PDF, on the same page");

  const route = readFileSync(new URL("../app/api/recruitment/job-posts/render/route.ts", import.meta.url), "utf8");
  assert.ok(route.includes("instanceof JobPostTooLongError) return recruitmentProblem(error.message, 422)"), "the route answers a post that cannot fit with a 422 and the plain message");
  assert.ok(route.includes('entityType: "job_post_download"'), "every download leaves an audit row");
  assert.equal(occurrences(route, "await record("), 2, "the picture/PDF and the full set each record once the file exists");
  assert.ok(route.indexOf("renderJobPostBundle(content, template)") < route.indexOf("await record(null)") && route.indexOf("const drawn =") < route.indexOf("await record(area"), "a row is written only AFTER the file was drawn, so a refused post is never logged as downloaded");
  const audit = readFileSync(new URL("../src/lib/admin/audit.ts", import.meta.url), "utf8");
  assert.ok(audit.includes('"job_post_download"'), "the audit union names the download entity type");

  assert.ok(page.includes("<FitBadge") && page.includes('"Fits at full size"') && page.includes("Text ${Math.round(fit.k * 100)}%"), "each design and the preview show how much the text shrank");
  assert.ok(page.includes("event.source !== frame.current.contentWindow"), "only a message from the preview's own frame is believed");
  assert.equal(occurrences(page, "mainFit?.limited === true"), 2, "the picture and PDF buttons switch off for a post that is too long");

  // ── The mark never sits on a white box, and the Arabic wordmark is a faint watermark (owner 2026-10-16) ──
  // Every design takes the logo variant its ground needs: on-light on white paper, on-dark on the two
  // darker grounds. The white "plate" behind the mark is gone, and the Arabic wordmark is one flat ink
  // through a mask — never a masthead, on Executive, Split and the four designs that began as his own posts.
  const darkGround = new Set(["night-blueprint", "anti-infective", "cns", "hr-premium"]);
  const watermarked = new Set(["executive", "split", "anti-infective", "cns", "hr-premium", "calligraphy"]);
  for (const { key } of JOB_POST_TEMPLATES) {
    const html = renderJobPostHtml(post({ areas: AREAS }), key, ASSETS);
    assert.ok(!html.includes('class="plate"') && !html.includes(".plate {"), `${key}: no white plate behind the logo`);
    assert.equal(occurrences(html, ` src="${ASSETS.logoOnDark}"`), darkGround.has(key) ? 1 : 0, `${key}: the on-dark mark is used on the dark grounds only`);
    assert.equal(occurrences(html, ` src="${ASSETS.logoOnBlue}"`), key === "bold-blue" ? 1 : 0, `${key}: the reverse mark is used on the brand-blue ground only`);
    assert.equal(occurrences(html, ` src="${ASSETS.logo}"`), key === "bold-blue" || darkGround.has(key) ? 0 : 1, `${key}: the on-light mark is used on white paper only`);
    assert.equal(occurrences(html, 'class="wm"'), watermarked.has(key) ? 1 : 0, `${key}: the Arabic watermark is drawn once, on the designs that carry it`);
    assert.ok(html.includes(`mask-image: url("${ASSETS.arabic}")`), `${key}: the Arabic wordmark is a mask, so it prints in one flat ink`);
  }
  assert.ok(!renderJobPostHtml(post(), "bold-blue", ASSETS).includes("<img src=\"" + ASSETS.arabic), "the Arabic wordmark is never an <img> — never a masthead");
  assert.ok(render.includes("Object.entries(JOB_POST_ASSET_FILES)") && builder.includes("Object.entries(JOB_POST_ASSET_FILES)"), "the download and the preview load ONE list of files, so they cannot disagree");
  for (const file of Object.values(JOB_POST_ASSET_FILES)) assert.ok(existsSync(`public/${file.path}`), `public/${file.path} is in the repo`);

  // ── Download all draws every area on ONE browser page (22 Dec 2026) ──
  // Global names survive the next document there, so a bare `const` in any script failed the second
  // picture; and Chromium never reports "networkidle0" for a second inlined document, so it timed out.
  for (const { key } of JOB_POST_TEMPLATES) {
    const scripts = [...renderJobPostHtml(post({ areas: AREAS }), key, ASSETS).matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]!);
    assert.ok(scripts.length, `${key}: the layout pass is in the page`);
    // No DOM here on purpose: a name declared twice is refused before the script's first line runs, so any
    // other error is only the missing page.
    const browser = createContext({});
    const names: string[] = [];
    for (const script of [...scripts, ...scripts]) {
      try {
        runInContext(script, browser);
      } catch (error) {
        names.push((error as Error).name);
      }
    }
    assert.ok(!names.includes("SyntaxError"), `${key}: its scripts can run a second time on the same page, or Download all fails`);
  }
  assert.ok(render.includes('waitUntil: "load"') && !render.includes('waitUntil: "networkidle0"'), "a second picture on one page never waits for a network that is not there");

  // ── The post stays on screen while the words are edited (owner 2026-10-16: "scrolling in job post page is frustrating") ──
  // The picture is 4:5, so taking its size from the COLUMN'S WIDTH made the right-hand column about
  // 1,560px tall against a ~900px screen — and a sticky block taller than the viewport pins once and
  // then scrolls away, which is why `xl:sticky` never helped. Measured in a harness at 1512×900:
  // 1,558px before, 876px after. Both halves carry it, so both are pinned.
  assert.ok(
    /boxClassName="[^"]*xl:h-\[clamp\([^"]*100vh[^"]*\)\][^"]*xl:w-auto/.test(page),
    "the preview takes its size from the SCREEN's height, not the column's width, so the sticky column fits one screen",
  );
  assert.ok(page.includes("sm:grid-cols-5"), "the ten designs sit on two rows from the small breakpoint up");
  assert.ok(page.includes("xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]"), "the picture is the first and larger column; the controls sit beside it");
  assert.ok(page.indexOf("The post — click any word and type") < page.indexOf('title="Job title"'), "the picture comes before the controls in the page");

  // ── Bold Blue polish (owner 2026-10-16: "enhance this") — scoped to Bold Blue, the others untouched ──
  // Two to four areas share the whole band instead of huddling at its left; a single area keeps its own
  // big chip; the two columns end on one line; and the smallest type grew, because a 1080px picture is
  // read at about a third of its width on a phone.
  const blue = renderJobPostHtml(post({ areas: ["Alexandria", "Behira"] }), "bold-blue", ASSETS);
  assert.ok(blue.includes(".areas.ink.few .al { flex: 1; flex-wrap: nowrap; gap: 0; box-shadow: inset 0 0 0 2px rgba(255,255,255,.75); }") && blue.includes(".areas.ink.few .al span + span { border-left"), "Bold Blue: two to four areas sit in ONE field, split by a hairline (owner: \"alexandria and behira in one field\")");
  assert.ok(!blue.includes(".areas.ink.one .al { flex: 1"), "Bold Blue: a single area is not stretched across the band");
  assert.ok(blue.includes(".n ul { justify-content: space-between; }"), "Bold Blue: the needs column spreads to end level with the duties column");
  assert.ok(blue.includes("font-size: 17px; line-height: 1.5;"), "Bold Blue: the apply line is large enough to read on a phone");
  for (const { key } of JOB_POST_TEMPLATES) {
    if (key === "bold-blue") continue;
    assert.ok(!renderJobPostHtml(post({ areas: ["Alexandria", "Behira"] }), key, ASSETS).includes(".areas.ink.few .al {"), `${key}: the Bold Blue band polish stays out of the other designs`);
  }
  // ── Typing on the picture (owner 2026-10-16: "make me able to edit anywhere and write anything, exactly as the HR form is") ──
  // The picture is the editing surface. A duty or requirement writes back into the draft's own list
  // (so "Save to title" keeps it); every other word is a per-post edit applied to the finished HTML,
  // which is why the preview, the per-area picture and the download cannot disagree.
  const typedPost = post({ areas: ["Alexandria"], duties: [{ lead: "Lead", rest: "the team & grow it" }], needs: [{ lead: "Car", rest: "owned" }] });
  for (const { key } of JOB_POST_TEMPLATES) {
    const plain = renderJobPostHtml(typedPost, key, ASSETS);
    assert.equal(occurrences(plain, 'data-f="d0"'), 1, `${key}: the first duty names its own place`);
    assert.equal(occurrences(plain, 'data-f="n0"'), 1, `${key}: the first requirement names its own place`);
    assert.ok(!plain.includes("jobPostEdit") && !plain.includes("contenteditable"), `${key}: a download is never editable`);
    const live = renderJobPostHtml(typedPost, key, ASSETS, { editable: true });
    assert.ok(live.includes("jobPostEdit") && live.includes("pointer-events: none !important"), `${key}: the preview carries the typing script and lets clicks reach the words`);
    assert.equal(occurrences(live, "</body>"), 1, `${key}: the script is inside the one body`);
    assert.ok(live.includes("window.__jobPostRefit"), `${key}: the layout pass can run again after a word is typed`);
    // Found by typing in a real browser: a retyped duty came back all bold, and its old text nodes were
    // reported as deleted words. A line is read back as bold-opening-then-rest (the opening ends in a
    // colon) and redrawn, and words inside a list line are never also counted as post edits.
    assert.ok(live.includes("n.__f = inList(n)") && live.includes("if (n.__f) return;"), `${key}: a list line's words are not also reported as typed-over words`);
    assert.ok(live.includes("^([^:]{1,40}:)") && live.includes('p.innerHTML = "<b>"'), `${key}: a retyped line is split at its colon and redrawn, so the picture shows what will print`);
  }
  const base = renderJobPostHtml(typedPost, "bold-blue", ASSETS);
  const typed = renderJobPostHtml(
    { ...typedPost, edits: { "We are hiring": "Join us <now>", "What you need": "You bring", "Full-time": "Part-time", Lead: "NOT A PASSAGE OF ITS OWN" } },
    "bold-blue",
    ASSETS,
  );
  assert.ok(typed.includes("Join us &lt;now&gt;") && !typed.includes(">We are hiring<"), "a fixed label typed over is replaced, and what was typed is escaped, never markup");
  assert.ok(typed.includes("You bring") && typed.includes("Part-time"), "a heading and a fact typed over are replaced");
  assert.ok(typed.includes("<b>Lead</b> the team &amp; grow it"), "a duty is never touched by an edit — it writes back to the list instead");
  assert.equal(typed.split("<style>")[1]!.split("</style>")[0], base.split("<style>")[1]!.split("</style>")[0], "typed words never reach the stylesheet");
  assert.ok(applyTextEdits(base, { Alexandria: "Alex" }).includes("<i></i>Alex<"), "an area name typed over prints as typed");
  assert.equal(applyTextEdits(base, {}), base, "no edits is the same HTML");
  assert.ok(
    applyTextEdits("<body><div>  Hello &amp; welcome  </div><script>x</script></body>", { "Hello & welcome": "Hi" }).includes("<div>  Hi  </div>"),
    "an entity in the template matches the text the browser reads, and the spacing around it is kept",
  );
  const twoAreas = { ...typedPost, edits: { "We are hiring": "Join us" }, areas: ["A", "B"] };
  assert.equal(jobPostForArea(twoAreas, "A").edits?.["We are hiring"], "Join us", "the per-area picture keeps the post's typed words");
  assert.ok(renderJobPostHtml(jobPostForArea(twoAreas, "A"), "bold-blue", ASSETS).includes(">Join us<"), "and prints them");

  assert.deepEqual(coerceTextEdits({ " a  b ": "c", x: 3, "": "y", same: "same" }), { "a b": "c" }, "a pair needs a real key, a string value and an actual change");
  assert.deepEqual(coerceTextEdits(["a"]), {}, "an array is not a set of edits");
  assert.deepEqual(coerceTextEdits("nope"), {}, "neither is a string");
  assert.equal(
    Object.keys(coerceTextEdits(Object.fromEntries(Array.from({ length: JOB_POST_MAX_EDITS + 50 }, (_v, i) => [`k${i}`, "v"])))).length,
    JOB_POST_MAX_EDITS,
    "a request cannot make the renderer carry unbounded edits",
  );
  assert.deepEqual(coerceTextEdits({ ["k".repeat(401)]: "v", ok: "v".repeat(401) }), {}, "an over-long passage is dropped on either side");
  const draftForEdits = coerceTitleDraft({ title: "T", department: "Sales", duties: [{ lead: "a", rest: "b" }], needs: [{ lead: "c", rest: "d" }] });
  assert.equal(contentFromDraft(draftForEdits, { areas: [], line: null }, { careers: "c", whatsapp: "1" }).edits, undefined, "a post with no typed words carries no edits key");
  assert.deepEqual(contentFromDraft(draftForEdits, { areas: [], edits: { a: "b" }, line: null }, { careers: "c", whatsapp: "1" }).edits, { a: "b" }, "typed words reach the post's content");

  // The messages from the frame are believed only after their shape is checked.
  assert.equal(readPictureEdit(null), null);
  assert.equal(readPictureEdit({ edits: {}, bound: {} }), null, "a message with no verdict on unmapped text is refused");
  assert.deepEqual(
    readPictureEdit({ edits: { a: "b", c: 4 }, bound: { d0: { lead: "x", rest: "y" }, d1: { lead: 1, rest: "y" } }, unmapped: false }),
    { bound: { d0: { lead: "x", rest: "y" } }, edits: { a: "b" }, unmapped: false },
    "only strings survive",
  );

  // Where typed words go: lists write back to the rows they came from, skipping rows the picture never printed.
  const rows = [{ lead: "One", rest: "first" }, { lead: "", rest: "" }, { lead: "Two", rest: "second" }];
  const written = writeBack(rows, "d", { d1: { lead: "Two", rest: "changed" } });
  assert.deepEqual(written[2], { lead: "Two", rest: "changed" }, "the second PRINTED line is the third row, because the blank row between them is not printed");
  assert.deepEqual(written[1], { lead: "", rest: "" }, "the blank row stays blank");
  assert.equal(writeBack(rows, "d", { d0: { lead: "One", rest: "first" } }), rows, "nothing typed is the same list, so nothing is marked unsaved");
  // Edits: the frame reports its whole difference from the html it loaded.
  assert.deepEqual(layerEdits({}, { A: "B" }), { A: "B" }, "a new edit is added");
  assert.deepEqual(layerEdits({ A: "B" }, {}), { A: "B" }, "an edit baked into the loaded frame stays");
  assert.deepEqual(layerEdits({ A: "B" }, { B: "C" }), { A: "C" }, "typed over twice, in different loads, is one edit from the original");
  assert.deepEqual(layerEdits({ A: "B" }, { B: "A" }), {}, "typed back to the original, it drops out");
  assert.deepEqual(layerEdits({}, { A: "A" }), {}, "a no-op is not an edit");

  // The screen: the frame is typed on, the lists write back, other words become edits, and a reload only
  // happens when the picture's own typing did not cause the new html.
  assert.ok(page.includes("onEdit={typeOnPicture}") && page.includes("readPictureEdit(data.jobPostEdit)"), "the picture reports what is typed over it");
  assert.ok(page.includes("if (mainHtml !== echo)"), "the frame is not reloaded by its own typing, which would throw the cursor away");
  assert.ok(page.includes("areas, edits, format, line: postLine"), "the download carries the typed words");
  assert.ok(page.includes("{ editable: true }") && page.includes("const { edits: _typed, ...plain } = content;"), "only the main preview is editable; the design thumbnails never show typed-over labels");
  assert.ok(page.includes('!onEdit && "pointer-events-none"'), "a thumbnail stays a still picture");
  const route2 = readFileSync(new URL("../app/api/recruitment/job-posts/render/route.ts", import.meta.url), "utf8");
  assert.ok(route2.includes("coerceTextEdits(body.edits)") && route2.includes("areaNoun, areas, edits, line"), "the server re-checks the typed words and prints them");
}
