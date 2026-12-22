import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import { GET as applicantCounts } from "../app/api/public/apply/counts/route.ts";
import { OwnPictureError, ownPictureFromDataUrl } from "../src/lib/recruitment/job-posts/own-picture.ts";
import { websiteApplyCoverMessage } from "../src/lib/recruitment/inbound/website-apply.ts";
import { extractChannelCode } from "../src/lib/recruitment/outreach/channel-code.ts";
import { closeJobCardOnWebsite, linkedInApplyUrl, publishJobCardToWebsite, readOpenCareersCards, WebsiteCareersError } from "../src/lib/recruitment/job-posts/website.ts";
import { CAREERS_ROUTES, cardDescriptionEn, careersGuard, careersRouteForTitle, cardTitle, publishCard, publishCardViolations } from "../src/lib/recruitment/job-posts/website-cards.ts";

const CARD = { descAr: "وصف", descEn: "A description.", location: "Heliopolis, Cairo", titleAr: "مندوب", titleEn: "Medical Representative — Heliopolis" };
const PICTURE = new Uint8Array([1, 2, 3]);

async function withFetch(answer: (url: string, init: RequestInit) => Response | Promise<Response>, run: (calls: { init: RequestInit; url: string }[]) => Promise<void>) {
  const realFetch = globalThis.fetch;
  const realToken = process.env.SATO_WEBSITE_INTEGRATION_TOKEN;
  const calls: { init: RequestInit; url: string }[] = [];
  process.env.SATO_WEBSITE_INTEGRATION_TOKEN = "test-token";
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ init, url: String(url) });
    return answer(String(url), init);
  }) as typeof fetch;
  try {
    await run(calls);
  } finally {
    globalThis.fetch = realFetch;
    if (realToken === undefined) delete process.env.SATO_WEBSITE_INTEGRATION_TOKEN;
    else process.env.SATO_WEBSITE_INTEGRATION_TOKEN = realToken;
  }
}

/** What the careers counts route sends for these applicants, with the database stubbed. */
async function countsFor(candidates: { applied_for_job_title: string; id: string; preferred_area_name: string; preferred_region_code: string }[]) {
  const names = ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"] as const;
  const kept = names.map((name) => process.env[name]);
  const realFetch = globalThis.fetch;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://careers-counts.supabase.test";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-key";
  globalThis.fetch = (async (input: RequestInfo | URL) =>
    Response.json(String(input instanceof Request ? input.url : input).includes("/ats_candidates") ? candidates : [])) as typeof fetch;
  try {
    const answer = await applicantCounts(new Request("https://phoenix.test/api/public/apply/counts"));
    assert.equal(answer.status, 200);
    return (await answer.json()) as { roles: Record<string, { byArea?: { area: string; count: number }[] }> };
  } finally {
    globalThis.fetch = realFetch;
    names.forEach((name, i) => {
      if (kept[i] === undefined) delete process.env[name];
      else process.env[name] = kept[i];
    });
  }
}

function refusal(status: number, code: string): Response {
  return Response.json({ data: null, error: { code, message: code }, meta: null }, { status });
}

async function refusedWith(run: () => Promise<unknown>): Promise<WebsiteCareersError> {
  try {
    await run();
  } catch (error) {
    assert.ok(error instanceof WebsiteCareersError, "a refusal reads as a sentence for the person, never a raw error");
    return error;
  }
  throw new Error("expected a refusal");
}

/** The first bytes of a PNG: signature, then IHDR with this width and height. */
function pngBytes(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

/** A JPEG start: SOI, an APP0 segment, then SOF0 with this height and width. */
function jpegBytes(width: number, height: number): Uint8Array {
  const app0 = [0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
  const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
  return new Uint8Array([0xff, 0xd8, ...app0, ...sof, 0xff, 0xd9]);
}

function dataUrl(bytes: Uint8Array, label = "png"): string {
  return `data:image/${label};base64,${Buffer.from(bytes).toString("base64")}`;
}

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) sourceFiles(full, out);
    else if (/\.(ts|tsx|mjs)$/.test(name)) out.push(full);
  }
  return out;
}

export async function runRecruitmentJobPostWebsiteTests() {
  // The route list: first match wins, and the title that started this has no form.
  assert.equal(CAREERS_ROUTES.length, 10);
  assert.equal(careersRouteForTitle("Medical Representative — Heliopolis")?.roleKey, "medical_representative");
  assert.equal(careersRouteForTitle("District Manager — Alexandria & Behira")?.roleKey, "district_manager");
  assert.equal(careersRouteForTitle("Personnel Specialist / Senior Personnel Specialist")?.roleKey, "personnel");
  assert.equal(careersRouteForTitle("National Sales Manager")?.roleKey, "national_sales_manager");
  // The two open requisitions titled this way reached no apply form until 20 Dec 2026; the website's
  // ROLE_ROUTES carries the same widened pattern.
  assert.equal(careersRouteForTitle("District Sales Manager")?.roleKey, "district_manager", "a District Sales Manager applies as a District Manager");
  assert.equal(careersRouteForTitle("National Sales Manager")?.roleKey, "national_sales_manager", "the wider pattern never takes the NSM");
  // The owner's choice, 20 Dec 2026: an HR Operations Specialist applies on the Personnel form.
  assert.equal(careersRouteForTitle("HR Operations Specialist")?.roleKey, "personnel", "an HR Operations job reaches the Personnel form");
  assert.equal(careersRouteForTitle("HR Section Head")?.roleKey, "hr_section_head", "the HR Section Head still reaches its own form");
  assert.equal(careersRouteForTitle("Accountant"), null, "a title with no apply form");

  // The live cards' shape.
  assert.equal(cardTitle("Medical Representative", "Heliopolis"), "Medical Representative — Heliopolis");
  assert.equal(cardTitle("Product Manager", null), "Product Manager");
  // 🔴 TWO AREAS ARE PRINTED IN PLAIN WORDS (owner, 23 Dec 2026: "Fix the two names"), and an area merely like
  // them is left alone.
  assert.equal(cardTitle("Medical Representative", "Down town"), "Medical Representative — Downtown");
  assert.equal(cardTitle("Medical Representative", "Giza - Giza Centers"), "Medical Representative — Giza Centers");
  assert.equal(cardTitle("Medical Representative", "Haram - Faisal"), "Medical Representative — Haram - Faisal");
  // The website finds a card's applicants by looking for Phoenix's area name inside the card's title
  // (`phoenix-counts.service.ts`), so the counts carry the printed name, both spellings under one number.
  const applicant = (id: string, preferred_area_name: string, preferred_region_code: string) => ({ applied_for_job_title: "Medical Representative", id, preferred_area_name, preferred_region_code });
  const counts = await countsFor([
    applicant("1", "Down town", "CA"),
    applicant("2", "Downtown", "CA"),
    applicant("3", "Giza - Giza Centers", "GZ"),
    applicant("4", "Heliopolis", "CA"),
  ]);
  const byArea = counts.roles.medical_representative?.byArea ?? [];
  const countOnCard = (area: string) => byArea.find((row) => cardTitle("Medical Representative", area).toLowerCase().includes(row.area.toLowerCase()))?.count;
  assert.deepEqual([countOnCard("Down town"), countOnCard("Giza - Giza Centers"), countOnCard("Heliopolis")], [2, 1, 1], "each card shows its own area's applicants");
  assert.equal(
    cardDescriptionEn({ duties: [{ lead: "Visit doctors", rest: "weekly." }], headline: "Join us\nnow", needs: [{ lead: "Two years", rest: "" }] }),
    "Join us now\n\nWhat you will do:\n• Visit doctors weekly.\n\nWhat you need:\n• Two years",
    "the website draws headings and real bullets from these lines; one paragraph was unreadable there",
  );
  assert.equal(
    cardDescriptionEn({ duties: [], headline: null, needs: [{ lead: "Two years", rest: "" }] }),
    "What you need:\n• Two years",
    "an empty list leaves no heading behind",
  );

  // What a press refuses before anything is sent.
  assert.deepEqual(publishCardViolations(CARD), []);
  assert.match(publishCardViolations({ ...CARD, titleEn: "Sales Supervisor" })[0]!, /reaches no apply form/);
  assert.deepEqual(publishCardViolations({ ...CARD, descEn: " " }), ["Write the English description."]);

  // 🔴 ENGLISH ALONE IS ENOUGH (owner, 23 Dec 2026: "the job post be in english"). The website refuses an
  // empty Arabic field, so each one left empty carries the English; what was typed goes up as typed.
  const typed = { area: "Suez", areaAr: "", descAr: " ", descEn: "Do the job.", location: "Suez, Egypt", title: "Medical Representative", titleAr: "" };
  assert.deepEqual(publishCard(typed), { descAr: "Do the job.", descEn: "Do the job.", location: "Suez, Egypt", titleAr: "Medical Representative — Suez", titleEn: "Medical Representative — Suez" });
  assert.deepEqual(publishCardViolations(publishCard(typed)), [], "a card typed in English only is published");
  assert.equal(publishCard({ ...typed, areaAr: "السويس", titleAr: "مندوب" }).titleAr, "مندوب — السويس");
  assert.equal(publishCard({ ...typed, titleAr: "مندوب" }).titleAr, "مندوب — Suez", "an Arabic title without the Arabic area still names the area");
  assert.equal(publishCard({ ...typed, area: "Down town", titleAr: "مندوب" }).titleAr, "مندوب — Downtown", "the English area under an Arabic title is the printed one too");
  assert.equal(publishCard({ ...typed, area: null, title: "Product Manager" }).titleAr, "Product Manager");
  assert.equal(publishCard({ ...typed, descAr: "وصف" }).descAr, "وصف");
  assert.deepEqual(publishCardViolations(publishCard({ ...typed, descEn: "" })), ["Write the English description."], "with no English there is nothing to publish");
  assert.match(publishCardViolations({ ...CARD, descEn: "x".repeat(5001) })[0]!, /at most 5000/);

  // The guard: warnings are what someone would feel, notes are true and allowed.
  const card = (title: string) => ({ id: title, location: null, slug: title, title });
  const report = careersGuard({
    cards: [card("Medical Representative — Heliopolis"), card("Personnel Specialist"), card("Sales Star")],
    requisitionTitles: ["Medical Representative", "Medical Representative", "Product Manager", "Regional Wizard"],
    titles: ["Medical Representative", "Sales Supervisor"],
  });
  assert.equal(report.requisitions, 4);
  assert.equal(report.openCards, 3);
  assert.deepEqual(report.warnings, [
    "The open card “Sales Star” reaches no apply form, so applicants are offered email only.",
    "The job title “Sales Supervisor” reaches no apply form, so Publish will refuse it.",
    "1 active requisition for “Product Manager” with no open card for that role.",
    "1 active requisition for “Regional Wizard”: the careers page has no role for this title.",
  ]);
  assert.ok(report.notes.includes("The open card “Personnel Specialist” has no active requisition behind it."));
  assert.ok(report.notes.includes("Office Coordinator has no open card on the careers page."));
  assert.ok(!report.notes.some((note) => note.startsWith("Product Manager has no open card")), "a warned role is not repeated as a note");
  assert.ok(!report.notes.some((note) => note.startsWith("Medical Representative has no")), "a role with a card has no such note");

  // The publish call: the token in Authorization, the five fields and the picture, nothing else.
  await withFetch(
    () => Response.json({ data: { id: "c1", slug: "medical-rep", status: "OPEN" }, error: null, meta: null }, { status: 201 }),
    async (calls) => {
      assert.deepEqual(await publishJobCardToWebsite(CARD, PICTURE, "post.png"), { id: "c1", slug: "medical-rep" });
      assert.equal(calls.length, 1, "one press sends one call, never a retry");
      assert.equal(calls[0]!.url, "https://api.satopharma.com/api/v1/integrations/jobs");
      assert.equal((calls[0]!.init.headers as Record<string, string>).Authorization, "Bearer test-token");
      const form = calls[0]!.init.body as FormData;
      assert.deepEqual([...form.keys()].sort(), ["descAr", "descEn", "image", "location", "titleAr", "titleEn"], "the website's strict schema refuses anything else");
      assert.equal((form.get("image") as File).name, "post.png");
    },
  );

  // A refusal reads in words, and the status tells the screen what happened.
  for (const [status, code, expected, words] of [
    [401, "INTEGRATION_TOKEN_REFUSED", 502, /key on the two systems/],
    [409, "ALREADY_OPEN", 409, /already has this exact title/],
    [422, "NO_APPLY_ROUTE", 422, /no apply form/],
    [429, "RATE_LIMITED", 503, /too many failed attempts/],
    [500, "INTERNAL", 502, /may or may not exist/],
  ] as const) {
    await withFetch(
      () => refusal(status, code),
      async () => {
        const error = await refusedWith(() => publishJobCardToWebsite(CARD, PICTURE, "post.png"));
        assert.equal(error.status, expected);
        assert.match(error.message, words);
      },
    );
  }

  // No answer is never read as a card that exists, or one that does not.
  await withFetch(
    () => Promise.reject(new Error("timeout")),
    async () => {
      const error = await refusedWith(() => publishJobCardToWebsite(CARD, PICTURE, "post.png"));
      assert.match(error.message, /may or may not exist/);
    },
  );

  // Without a token nothing leaves this system at all.
  await withFetch(
    () => Response.json({}),
    async (calls) => {
      delete process.env.SATO_WEBSITE_INTEGRATION_TOKEN;
      const error = await refusedWith(() => publishJobCardToWebsite(CARD, PICTURE, "post.png"));
      assert.match(error.message, /no key for the website/);
      assert.equal(calls.length, 0);
    },
  );

  // Closing is the only change sent.
  await withFetch(
    () => Response.json({ data: { id: "c1", slug: "s", status: "CLOSED" }, error: null, meta: null }),
    async (calls) => {
      await closeJobCardOnWebsite("c1");
      assert.equal(calls[0]!.url, "https://api.satopharma.com/api/v1/integrations/jobs/c1");
      assert.equal(calls[0]!.init.method, "PATCH");
      assert.equal(calls[0]!.init.body, JSON.stringify({ status: "CLOSED" }));
    },
  );

  // The guard's read: pages, open cards only, and a failure throws rather than reading as an empty page.
  await withFetch(
    (url) => {
      const page = new URL(url).searchParams.get("page");
      const row = (id: string, status: string) => ({ id, location: "Cairo", slug: id, status, titleEn: id });
      return Response.json({ data: page === "1" ? [row("a", "OPEN"), row("b", "CLOSED")] : [row("c", "OPEN")], error: null, meta: { totalPages: 2 } });
    },
    async () => {
      assert.deepEqual((await readOpenCareersCards()).map((row) => row.id), ["a", "c"]);
    },
  );
  await withFetch(
    () => new Response("no", { status: 503 }),
    async () => {
      await assert.rejects(readOpenCareersCards(), /503/);
    },
  );

  // A person's own picture: a 4:5 PNG or JPEG of at least 1080 wide, typed by its bytes, refused in words.
  const ownPng = ownPictureFromDataUrl(dataUrl(pngBytes(2160, 2700)));
  assert.deepEqual([ownPng.contentType, ownPng.extension, ownPng.width, ownPng.height], ["image/png", "png", 2160, 2700]);
  const ownJpeg = ownPictureFromDataUrl(dataUrl(jpegBytes(1080, 1350), "png"));
  assert.deepEqual([ownJpeg.contentType, ownJpeg.extension, ownJpeg.width, ownJpeg.height], ["image/jpeg", "jpg", 1080, 1350], "the bytes decide the type, never the label");
  assert.throws(() => ownPictureFromDataUrl(dataUrl(pngBytes(1080, 1080))), (error: unknown) => error instanceof OwnPictureError && /4:5 portrait[^]*1080 × 1080/.test(error.message));
  assert.throws(() => ownPictureFromDataUrl(dataUrl(pngBytes(800, 1000))), /at least 1080 × 1350/);
  assert.throws(() => ownPictureFromDataUrl(dataUrl(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0]), "gif")), /PNG or JPEG/);
  assert.throws(() => ownPictureFromDataUrl("https://example.com/post.png"), /could not be read/);
  assert.throws(() => ownPictureFromDataUrl(`data:image/png;base64,${"A".repeat(Math.ceil((8 * 1024 * 1024 + 3) / 3) * 4)}`), /larger than 8 MB/);

  // A real-sized picture (the hand-made post is 3.5 MB, about 4.7 MB as text) is read without a stack overflow.
  const bigPng = new Uint8Array(3_600_000);
  bigPng.set(pngBytes(2160, 2700));
  assert.equal(ownPictureFromDataUrl(dataUrl(bigPng)).bytes.length, 3_600_000);

  // ...and it goes to the website under its own type and name.
  await withFetch(
    () => Response.json({ data: { id: "c2", slug: "dm-delta-2", status: "OPEN" }, error: null, meta: null }, { status: 201 }),
    async (calls) => {
      await publishJobCardToWebsite(CARD, ownJpeg.bytes, "district-manager-delta-2.jpg", ownJpeg.contentType);
      const image = (calls[0]!.init.body as FormData).get("image") as File;
      assert.equal(image.name, "district-manager-delta-2.jpg");
      assert.equal(image.type, "image/jpeg");
    },
  );
  const publishRoute = readFileSync("app/api/recruitment/job-posts/publish/route.ts", "utf8");
  assert.ok(publishRoute.includes("const picture = own ? own.bytes : await renderJobPostPng(one, template);"), "the press sends the person's picture when they chose one, else the drawn one");
  assert.ok(publishRoute.includes("error instanceof OwnPictureError) return recruitmentProblem(error.message, 400)"));

  // 🔴 ONLY A PERSON'S PRESS PUBLISHES: the one route is the only caller, with no cron, autopilot or retry.
  const callers = ["app", "src", "scripts"]
    .flatMap((dir) => sourceFiles(dir))
    .filter((file) => !file.endsWith(path.join("job-posts", "website.ts")) && readFileSync(file, "utf8").includes("publishJobCardToWebsite"))
    .map((file) => file.split(path.sep).join("/"));
  assert.deepEqual(callers, ["app/api/recruitment/job-posts/publish/route.ts"]);

  // The LinkedIn apply link: the card's own address, and a source the intake's one reader finds again.
  const linkedIn = new URL(linkedInApplyUrl("district-manager-giza"));
  assert.equal(linkedIn.origin + linkedIn.pathname, "https://satopharma.com/en/careers/apply");
  assert.equal(linkedIn.searchParams.get("slug"), "district-manager-giza");
  const ref = linkedIn.searchParams.get("ref");
  assert.equal(extractChannelCode([websiteApplyCoverMessage("District Manager", ref)]), "PX-LNKD", "a LinkedIn applicant is counted under LinkedIn Jobs");
  // A link with no source, or a mangled one, is still an application: it only carries no source.
  for (const none of [null, "", "linkedin", "PX-", "PX-ABCDEFGHIJK", "PX-LNKD<script>"]) {
    assert.equal(websiteApplyCoverMessage("District Manager", none), "Applied via the Sato Pharma careers website for: District Manager");
  }
  const applyRoute = readFileSync("app/api/public/apply/route.ts", "utf8");
  assert.ok(applyRoute.includes('sourceRef: String(form.get("ref") ?? "") || null,'), "the public form hands the source on");
  assert.ok(readFileSync("src/lib/recruitment/inbound/website-apply.ts", "utf8").includes("coverMessage: websiteApplyCoverMessage(input.role.jobTitle, input.sourceRef),"), "the intake gets the message that carries it");

  // Both routes narrow to the Super Admin, and the Talent Acquisition seat keeps building and downloading.
  for (const file of ["app/api/recruitment/job-posts/publish/route.ts", "app/api/recruitment/job-posts/close/route.ts"]) {
    const route = readFileSync(file, "utf8");
    assert.match(route, /if \(!canPublishJobPosts\(access\)\)/, `${file} must check the Super Admin gate`);
    assert.match(route, /assertRealSessionForDecision\(access, /, `${file} must refuse a local preview session`);
    assert.ok(
      route.indexOf("assertRealSessionForDecision(access") < route.indexOf("readJsonObject(request)"),
      `${file} must refuse a preview session before it reads the request`,
    );
    assert.match(route, /writeAuditLog\(/, `${file} must leave an audit row`);
  }
  assert.match(readFileSync("src/lib/recruitment/access.ts", "utf8"), /function canPublishJobPosts[^]*?return access\.role === "Super Admin";/);

  // 🔴 A title save carries no Arabic, so it can never wipe what a person typed.
  const store = readFileSync("src/lib/recruitment/job-posts/service.ts", "utf8");
  const toRow = /function toRow[^]*?\n}\n/.exec(store)?.[0] ?? "";
  assert.ok(toRow.length > 0);
  assert.doesNotMatch(toRow, /title_ar|description_ar/);
}
