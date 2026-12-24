import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { GET as advertsGet, POST as advertsPost } from "../app/api/recruitment/job-posts/adverts/route.ts";
import { POST as renderPost } from "../app/api/recruitment/job-posts/render/route.ts";
import { canAccess, clearPermissionMatrixCache, type AccessContext, type PhoenixRole } from "../src/lib/auth/permissions.ts";
import { encodeQrText, qrSvgPath } from "../src/lib/qr/qr-code.ts";
import { cleanJobTitle } from "../src/lib/recruitment/applied-for.ts";
import { claimIntakeEvent } from "../src/lib/recruitment/inbound/cv-intake-service.ts";
import { isBuyerMessage } from "../src/lib/recruitment/inbound/whatsapp-buyer.ts";
import { keepRecentWithCode, takeRecentWhatsAppMessages } from "../src/lib/recruitment/inbound/whatsapp-message-buffer.ts";
import { isSosCodeRequest } from "../src/lib/recruitment/inbound/whatsapp-sos-code-request.ts";
import {
  isJobPostAdvertCode,
  jobPostAdvertCode,
  jobPostAdvertLink,
  jobPostAdvertMessage,
  type JobPostAdvert,
} from "../src/lib/recruitment/job-posts/advert-code.ts";
import {
  advertWords,
  candidateAdvert,
  countAdvertResults,
  listJobPostAdvertResults,
  listPostPlaces,
  recordJobPostAdverts,
  requireAdvertPlace,
} from "../src/lib/recruitment/job-posts/adverts.ts";
import { JOB_POST_TEMPLATES, jobPostAdvertOf, jobPostBundleContents, renderJobPostHtml, type JobPostAssets, type JobPostContent } from "../src/lib/recruitment/job-posts/templates.ts";
import { placeCodeOf } from "../src/lib/recruitment/outreach/advert-places.ts";
import { extractChannelCode, isValidChannelCode } from "../src/lib/recruitment/outreach/channel-code.ts";
import { createJobPostChannels, getChannelAttribution } from "../src/lib/recruitment/outreach/job-post-channels.ts";
import { withPostgrestStandIn, writesTo, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

// A QR code for each job post (owner, 24 Dec 2026: "Build item 118"). In the 60 days before, 489 of 490 WhatsApp
// applications could not be traced to a post. The loop has to close: the code on the picture is the code in the
// applicant's message, the one on their CV, and the one the list counts.

const GROUP = "PX-FMRG";
const ADVERT: JobPostAdvert = { areaNoun: "area", areas: ["Nasr City"], channelCode: GROUP, line: null, title: "Medical Representative" };
const NUMBER = "01159888247";
const HR: AccessContext = { hrId: "b-10", loginId: "stand-in", role: "Super Admin", scope: "company", source: "session" };

const place = (code: string, name: string, over: Row = {}): Row => ({ code, forwarder_identifiers: null, id: `id-${code}`, is_active: true, kind: "facebook_group", name, ...over });
const PLACES = (): Row[] => [
  place(GROUP, "Gulf and Egypt Reps"),
  place("PX-LNKD", "LinkedIn Jobs", { kind: "job_board" }),
  place("PX-OLD", "A closed group", { is_active: false }),
  place("PX-FORWARDED", "Forwarded", { forwarder_identifiers: ["01280000000"], kind: "referral" }),
];

const ASSETS = Object.fromEntries(
  ["fontRegular", "fontBold", "logo", "logoOnDark", "logoOnBlue", "arabic", "inter", "serif", "serifItalic", "connectome", "packForte", "packIntens"].map((key) => [key, "data:,"]),
) as JobPostAssets;
const post = (over: Partial<JobPostContent> = {}): JobPostContent => ({
  areas: ["Nasr City"],
  careers: "satopharma.com/careers",
  department: "Sales",
  duties: [{ lead: "Visit", rest: "your doctors" }],
  employment: "Full-time",
  headline: null,
  line: null,
  location: "Cairo",
  menuName: "Medical Representative",
  needs: [{ lead: "Pharmacy", rest: "graduate" }],
  reportsTo: "District Manager",
  title: "Medical Representative",
  whatsapp: NUMBER,
  ...over,
});

/** The code as a phone sees it: each module four pixels wide, with the white margin round it. */
async function scan(link: string): Promise<string | null> {
  const { default: jsQR } = await import("jsqr");
  const symbol = encodeQrText(link, { errorCorrection: "L" });
  const scale = 4;
  const side = (symbol.size + 8) * scale;
  const pixels = new Uint8ClampedArray(side * side * 4).fill(255);
  symbol.modules.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (!dark) return;
      for (let dy = 0; dy < scale; dy += 1) {
        for (let dx = 0; dx < scale; dx += 1) {
          const at = (((y + 4) * scale + dy) * side + (x + 4) * scale + dx) * 4;
          pixels[at] = pixels[at + 1] = pixels[at + 2] = 0;
        }
      }
    }),
  );
  return jsQR(pixels, side, side)?.data ?? null;
}

async function theCodeAndItsLink(): Promise<void> {
  const code = jobPostAdvertCode(ADVERT);
  // Pinned: posters already printed carry the codes worked out this way, and a second download must match them.
  assert.equal(code, "PX-Q89FQ3RQ", "the way a code is worked out never changes, or a reprinted poster counts as a new one");
  assert.ok(isJobPostAdvertCode(code) && isValidChannelCode(code), "it is a PX- code every reader already understands");

  assert.equal(jobPostAdvertCode({ ...ADVERT, title: "  medical   REPRESENTATIVE " }), code, "spacing and capitals are the same advert");
  const two = { ...ADVERT, areas: ["Nasr City", "Heliopolis"] };
  assert.equal(jobPostAdvertCode(two), jobPostAdvertCode({ ...two, areas: ["Heliopolis", "Nasr City"] }), "the order the areas were picked in changes nothing");
  assert.equal(jobPostAdvertCode({ ...ADVERT, areas: [] }), jobPostAdvertCode({ ...ADVERT, areaNoun: "region", areas: [] }), "with no area named, area or region says nothing");
  const different = [ADVERT, two, { ...ADVERT, channelCode: "PX-LNKD" }, { ...ADVERT, title: "District Manager" }, { ...ADVERT, line: "CNS" }, { ...ADVERT, areaNoun: "region" as const }, { ...ADVERT, areas: [] }];
  assert.equal(new Set(different.map(jobPostAdvertCode)).size, different.length, "another place, job, area, region or line is another advert");

  const seen = new Set<string>();
  for (let t = 0; t < 10; t += 1) for (let a = 0; a < 50; a += 1) for (let c = 0; c < 40; c += 1) seen.add(jobPostAdvertCode({ ...ADVERT, areas: [`Area ${a}`], channelCode: `PX-C${c}`, title: `Job ${t}` }));
  assert.equal(seen.size, 20_000, "twenty thousand adverts, twenty thousand codes");
  assert.ok([...seen].every(isJobPostAdvertCode), "and every one is well formed");
  for (const other of [GROUP, "PX-FORWARDED", "PX-Q1234567", "PX-QUALITY", null, ""]) assert.ok(!isJobPostAdvertCode(other), `${other} is not an advert's code`);

  const link = jobPostAdvertLink({ code, title: ADVERT.title, whatsapp: NUMBER })!;
  const url = new URL(link);
  assert.equal(`${url.origin}${url.pathname}`, "https://wa.me/201159888247", "it opens WhatsApp itself, on the advertised number");
  const typed = url.searchParams.get("text")!;
  assert.equal(typed, jobPostAdvertMessage(ADVERT.title, code), "with the message already typed");
  assert.equal(extractChannelCode([typed]), code, "and the reader of incoming messages finds the code in it");
  assert.equal(await scan(link), link, "a phone reads the QR code back to that link");

  assert.equal(cleanJobTitle(typed), "Medical Representative", "the job they are applying for is read from the same words, without the code");
  assert.equal(cleanJobTitle("Hello, I would like to apply for District Manager (Giza). Ref: PX-MRE"), "District Manager (Giza)", "and from the older link's words too");
  assert.ok(!isBuyerMessage(typed) && !isSosCodeRequest(typed), "it is an applicant's message: never a customer's, never a sign-in code");
  assert.equal(jobPostAdvertLink({ code, title: ADVERT.title, whatsapp: "" }), null, "no number, no link");
  assert.equal(jobPostAdvertLink({ code: GROUP, title: ADVERT.title, whatsapp: NUMBER }), null, "nor for a code that is not an advert's");
}

function thePictures(): void {
  const areas = ["Nasr City", "Heliopolis"];
  for (const { key } of JOB_POST_TEMPLATES) {
    const without = renderJobPostHtml(post(), key, ASSETS);
    assert.ok(!without.includes('class="qr"') && !without.includes("Scan to open"), `${key}: no place chosen, no code and the approved words`);
    assert.equal(renderJobPostHtml(post({ postedIn: null }), key, ASSETS), without, `${key}: and nothing else about the design moves`);

    const html = renderJobPostHtml(post({ postedIn: GROUP }), key, ASSETS);
    assert.equal(html.split('class="qr"').length - 1, 1, `${key}: one code on the picture`);
    const advert = jobPostAdvertOf(post({ postedIn: GROUP }))!;
    assert.ok(html.includes(`d="${qrSvgPath(encodeQrText(advert.link, { errorCorrection: "L" }))}"`), `${key}: and it is this advert's own`);
    assert.ok(html.includes("Scan to open WhatsApp, send your CV and choose"), `${key}: the words say what to do with it`);
    assert.ok(html.includes("011 5988 8247"), `${key}: the number still prints, for anyone who cannot scan`);
  }
  const set = jobPostBundleContents(post({ areas, postedIn: GROUP }));
  assert.deepEqual(set.map((one) => one.areas), [areas, ["Nasr City"], ["Heliopolis"]], "the full set is the all-areas picture, then one for each area");
  const codes = set.map((one) => jobPostAdvertOf(one)!.code);
  assert.equal(new Set(codes).size, 3, "and each picture carries its own code");
  assert.equal(codes[1], jobPostAdvertCode(ADVERT), "the area's picture is the same advert as that area posted alone");
  assert.equal(jobPostBundleContents(post({ postedIn: GROUP })).length, 1, "one area is one picture");
}

async function writtenDownBeforeItLeaves(): Promise<void> {
  const standIn: StandIn = { tables: { ats_job_post_adverts: [], ats_job_post_channels: PLACES() } };
  const stored = () => standIn.tables.ats_job_post_adverts!;
  await withPostgrestStandIn(standIn, async (seen) => {
    const two = { ...ADVERT, areas: ["Heliopolis"] };
    await recordJobPostAdverts([ADVERT, two], { design: "executive", hrId: "b-10" });
    assert.deepEqual(stored().map((row) => row.code), [jobPostAdvertCode(ADVERT), jobPostAdvertCode(two)], "one row for each picture that leaves");
    assert.deepEqual([stored()[0]!.title, stored()[0]!.areas, stored()[0]!.channel_code, stored()[0]!.created_by_hr_id], ["Medical Representative", ["Nasr City"], GROUP, "B-10"], "the job, the areas, the place and who made it");

    stored()[0]!.last_made_at = "2026-01-01T00:00:00.000Z";
    await recordJobPostAdverts([ADVERT], { design: null, hrId: "hr-7" });
    assert.equal(stored().length, 2, "the same poster again is the same advert");
    assert.ok(String(stored()[0]!.last_made_at) > "2026-12", "only its last-made time moves");
    assert.deepEqual([stored()[0]!.created_by_hr_id, stored()[0]!.design], ["B-10", "executive"], "who made it first stays, and taking the link alone keeps the design");

    stored()[0]!.title = "Another job";
    await assert.rejects(recordJobPostAdverts([ADVERT], { design: null, hrId: "b-10" }), /already uses this code/, "a code that belongs to another advert is refused, never shared");
    const before = writesTo(seen, "ats_job_post_adverts").length;
    await recordJobPostAdverts([], { design: null, hrId: "b-10" });
    assert.equal(writesTo(seen, "ats_job_post_adverts").length, before, "a post with no place writes nothing");

    assert.deepEqual((await listPostPlaces()).map((one) => one.code).sort(), [GROUP, "PX-LNKD"], "a closed place and a phone CVs are forwarded from are not places to post in");
    assert.deepEqual(await requireAdvertPlace(" px-fmrg "), { code: GROUP, name: "Gulf and Egypt Reps" });
    for (const wrong of ["PX-OLD", "PX-FORWARDED", "PX-NONE", "", null]) await assert.rejects(requireAdvertPlace(wrong), /not on the list of places/, `${wrong} is refused`);
  });

  await withPostgrestStandIn(
    { failWrites: { ats_job_post_adverts: { body: { code: "57014", message: "canceling statement" }, status: 500 } }, tables: { ats_job_post_adverts: [] } },
    async () => {
      await assert.rejects(recordJobPostAdverts([ADVERT], { design: null, hrId: "b-10" }), "a write that fails stops the download");
    },
  );

  const made = await withPostgrestStandIn({ tables: { ats_job_post_channels: PLACES() } }, async () => {
    const answer = await createJobPostChannels([{ code: jobPostAdvertCode(ADVERT), name: "A new group" }], HR);
    assert.equal(answer.created.length, 0, "a place cannot be given a code that belongs to a job post");
  });
  assert.equal(writesTo(made, "ats_job_post_channels").length, 0);

  // The picture's own route cannot be drawn here, so the order is read from it: the file is handed over last.
  const route = readFileSync("app/api/recruitment/job-posts/render/route.ts", "utf8").replace(/^\s*(\*|\/\/).*$/gm, "");
  for (const [write, handed] of [["await recordAdverts(jobPostBundleContents(content));", "return file(zip,"], ["await recordAdverts([one]);", "return file(drawn,"]] as const) {
    assert.ok(route.indexOf(write) > 0 && route.indexOf(write) < route.indexOf(handed), `${write} comes before the file is handed over`);
  }
}

async function theCodeReachesTheCv(): Promise<void> {
  const code = jobPostAdvertCode(ADVERT);
  const first = jobPostAdvertMessage(ADVERT.title, code);
  assert.deepEqual(keepRecentWithCode(["c", "b", first], 3), ["c", "b", first], "three texts, all kept");
  assert.deepEqual(keepRecentWithCode(["e", "d", "c", "b", first], 3), ["e", "d", first], "five texts: the one that names the post is never the one dropped");
  assert.deepEqual(keepRecentWithCode(["e", "d", "c", "b"], 3), ["e", "d", "c"], "no code anywhere, the newest three as before");
  assert.deepEqual(keepRecentWithCode([`Ref ${GROUP}`, "d", "c", first], 3), [`Ref ${GROUP}`, "d", "c"], "a newer code is already there, so nothing is swapped");
  assert.deepEqual(keepRecentWithCode([], 3), []);

  const minute = (ago: number) => new Date(Date.now() - ago * 60_000).toISOString();
  const texts = [first, "Good evening", "My name is Mona", "One second", "Here it is"];
  const standIn: StandIn = {
    tables: {
      ats_cv_intake_events: [],
      ats_job_post_channels: PLACES(),
      ats_whatsapp_inbound_messages: texts.map((body, index) => ({ body, id: `m${index}`, received_at: minute(10 - index), wa_id: "201000000001" })),
    },
  };
  await withPostgrestStandIn(standIn, async () => {
    const kept = await takeRecentWhatsAppMessages("201000000001", 3);
    assert.deepEqual(kept, ["Here it is", "One second", first], "somebody who writes five texts before the CV still says which post they saw");
    await claimIntakeEvent({ channel: "whatsapp", coverMessage: [...kept].reverse().join("\n"), providerMessageId: "wamid.1", senderIdentifier: "+201000000001" } as Parameters<typeof claimIntakeEvent>[0]);
    assert.equal(standIn.tables.ats_cv_intake_events![0]!.source_channel_code, code, "and the CV is stored with that post's code");
  });
}

const CAME = (candidate: string, code: string | null, over: Row = {}): Row => ({ candidate_id: candidate, created_at: "2026-12-24T09:00:00.000Z", id: `${candidate}-${code}-${String(over.id ?? "1")}`, outcome: "candidate_created", source_channel_code: code, ...over });
const advertRow = (advert: JobPostAdvert, over: Row = {}): Row => ({
  area_noun: advert.areaNoun,
  areas: [...advert.areas],
  channel_code: advert.channelCode,
  code: jobPostAdvertCode(advert),
  created_at: "2026-12-24T08:00:00.000Z",
  last_made_at: "2026-12-24T08:00:00.000Z",
  line: advert.line,
  title: advert.title,
  ...over,
});

async function whatEachPostBrought(): Promise<void> {
  const code = jobPostAdvertCode(ADVERT);
  const other = { ...ADVERT, areas: ["Down town", "Heliopolis"], line: "CNS" };
  const recent = new Date(Date.now() - 60 * 60_000).toISOString();
  const message = (id: string, conversation: string, body: string, direction = "inbound"): Row => ({ body, conversation_id: conversation, direction, id });
  const tables = {
    ats_cv_intake_events: [CAME("mona", code, { created_at: recent }), CAME("mona", code, { created_at: recent, id: "2" }), CAME("ali", GROUP, { created_at: recent }), CAME("sara", null, { created_at: recent }), CAME("lost", code, { created_at: recent, outcome: "failed" })],
    ats_job_post_adverts: [advertRow(ADVERT), advertRow(other, { last_made_at: "2026-12-24T12:00:00.000Z" })],
    ats_job_post_channels: PLACES(),
    whatsapp_inbox_messages: [
      message("1", "mona", jobPostAdvertMessage(ADVERT.title, code)),
      message("2", "mona", `again ${code.toLowerCase()}`),
      message("3", "yara", jobPostAdvertMessage(ADVERT.title, code)),
      message("4", "staff", `We use ${code} for this one`, "outbound"),
      message("5", "nobody", "Hello"),
    ],
  };
  await withPostgrestStandIn({ tables }, async () => {
    const results = await listJobPostAdvertResults();
    assert.deepEqual(results.map((row) => [row.code, row.chats, row.candidates]), [[jobPostAdvertCode(other), 0, 0], [code, 2, 1]], "people are counted, not messages or files; the newest post first");
    assert.equal(results[1]!.place, "Gulf and Egypt Reps", "the place by its name");

    const byPlace = await getChannelAttribution(90);
    assert.equal(byPlace.rows.find((row) => row.code === GROUP)!.candidates, 2, "a CV from the post's code also counts for the group it was posted in");
    assert.equal(byPlace.untracked, 1, "and is not counted as untracked");

    assert.deepEqual(await candidateAdvert("mona"), { place: "Gulf and Egypt Reps", post: "Medical Representative, Nasr City" }, "the record names the post and the place");
    assert.deepEqual(await candidateAdvert("ali"), { place: "Gulf and Egypt Reps", post: null }, "an older place code names the place alone");
    assert.equal(await candidateAdvert("sara"), null, "no code, nothing claimed");
  });
  await withPostgrestStandIn({ tables: { ats_cv_intake_events: [CAME("hany", "PX-FORWARDED")], ats_job_post_channels: PLACES() } }, async () => {
    assert.equal(await candidateAdvert("hany"), null, "a CV forwarded from a phone is never said to come from a post");
  });
  assert.equal(advertWords(other), "Medical Representative, Downtown and Heliopolis, CNS line", "said the way a person would, with the areas as they print");
  assert.equal(placeCodeOf(code, new Map([[code, GROUP]])), GROUP);
  assert.equal(placeCodeOf(GROUP, new Map()), GROUP);
  assert.equal(placeCodeOf(null, new Map()), null);
  assert.deepEqual(countAdvertResults([], [{ body: code, person: "x" }], []), [], "a code nobody recorded makes no row up");
  assert.match(readFileSync("src/lib/recruitment/hiring-analytics.ts", "utf8"), /code: placeCodeOf\([\s\S]{0,120}?, advertPlaces\)/, "the source-of-hire report reads each hire's code through the same rule");
}

const DEV = { APP_ENV: "development", NODE_ENV: "development", PHOENIX_ENABLE_DEV_AUTH_HEADERS: "true" };
const ask = (path: string, role: PhoenixRole | null, body?: unknown): Request =>
  new Request(`http://localhost:3000/api/recruitment/job-posts/${path}`, {
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { "content-type": "application/json", host: "localhost:3000", origin: "http://localhost:3000", ...(role ? { "x-phoenix-hr-id": "PREVIEW-NOBODY", "x-phoenix-role": role } : {}) },
    method: body === undefined ? "GET" : "POST",
  });

async function theRoutes(): Promise<void> {
  const request = { area: null, areaNoun: "area", areas: ["Nasr City"], line: null, postedIn: GROUP, title: "Medical Representative", whatsapp: "01000000000" };
  const standIn: StandIn = { tables: { ats_job_post_adverts: [], ats_job_post_channels: PLACES(), audit_logs: [] } };
  await withPostgrestStandIn(
    standIn,
    async () => {
      const made = await advertsPost(ask("adverts", "HR Resourcing", request));
      assert.equal(made.status, 200, "Talent Acquisition makes a code");
      const answer = (await made.json()) as { code: string; link: string };
      assert.equal(answer.code, jobPostAdvertCode(ADVERT));
      assert.ok(answer.link.startsWith("https://wa.me/201159888247?text="), "on the company's own number, whatever number the request carries");
      assert.equal(standIn.tables.ats_job_post_adverts!.length, 1, "and the advert is written down");

      for (const [bad, status] of [
        [{ ...request, postedIn: "PX-OLD" }, 409],
        [{ ...request, title: " " }, 400],
        [{ ...request, area: "Suez" }, 400],
        [{ ...request, areas: Array.from({ length: 13 }, (_, i) => `Area ${i}`) }, 400],
      ] as const) {
        assert.equal((await advertsPost(ask("adverts", "Super Admin", bad))).status, status);
      }
      assert.equal((await renderPost(ask("render", "Super Admin", { ...request, format: "png", postedIn: "PX-NONE", template: "executive", title: { needs: [{ lead: "Pharmacist", rest: "" }], title: "Medical Representative" } }))).status, 409, "the picture's route refuses a place that is not on the list");
      assert.equal(standIn.tables.ats_job_post_adverts!.length, 1, "nothing refused is written down");

      for (const role of ["Medical Rep", "District Manager", null] as const) {
        const refused = [await advertsPost(ask("adverts", role, request)), await advertsGet(ask("adverts", role))];
        assert.ok(refused.every((response) => response.status === 401 || response.status === 403), `${role ?? "a guest"} is refused both`);
      }
      // A seat granted recruitment later still does not get Job Posts: the page is for two seats, by name.
      standIn.tables.role_permission_overrides = ["read", "create"].map((action) => ({ action, is_allowed: true, resource: "recruitment", role_name: "HR Operations" }));
      clearPermissionMatrixCache();
      assert.equal(await canAccess({ hrId: "x", loginId: "x", role: "HR Operations", scope: "company", source: "session" }, "recruitment", "create"), true, "the grant is real, so the refusal below is the page's own");
      assert.deepEqual([(await advertsPost(ask("adverts", "HR Operations", request))).status, (await advertsGet(ask("adverts", "HR Operations"))).status], [403, 403], "recruitment alone does not open the posts' codes");

      const listed = (await (await advertsGet(ask("adverts", "Super Admin"))).json()) as { adverts: Array<{ code: string }> };
      assert.deepEqual(listed.adverts.map((row) => row.code), [answer.code]);
    },
    { env: DEV, resets: [clearPermissionMatrixCache] },
  );
}

/** The two things a person sees on the Job Posts page, pinned where a later edit would quietly drop them. */
function theScreen(): void {
  const builder = readFileSync("src/components/recruitment/job-post-builder.tsx", "utf8");
  assert.equal(builder.split("postedIn }, apply)").length - 1, 2, "the picture on screen and the one typed on both carry the place");
  assert.ok(builder.includes("postedIn: postedIn || null, template"), "and the download asks for the same one");
  assert.match(builder, /<\/section>\s*<\/div>\s*<\/div>\s*\{\/\*[^*]*\*\/\}\s*<JobPostAdvertList/, "the list sits below both columns: inside them, the pinned picture covered half of it");
  const picker = readFileSync("src/components/recruitment/job-post-place-picker.tsx", "utf8");
  assert.ok(picker.indexOf('await postJson("/api/recruitment/job-posts/adverts"') < picker.indexOf("saveQrImage(encodeQrText(made.link"), "the code saved alone is the server's answer, after the advert is written down");
  assert.ok(picker.includes("navigator.clipboard.writeText(made.link)"), "and so is the link copied");
}

export async function runJobPostAdvertTests(): Promise<void> {
  await theCodeAndItsLink();
  thePictures();
  await writtenDownBeforeItLeaves();
  await theCodeReachesTheCv();
  await whatEachPostBrought();
  await theRoutes();
  theScreen();
}
