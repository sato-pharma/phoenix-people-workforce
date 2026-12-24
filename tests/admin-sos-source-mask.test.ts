import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import ExcelJS from "exceljs";
import JSZip from "jszip";

import { GET as exportRoute } from "../app/api/sales/sos-dashboard/export/route.ts";
import { GET as dashboardRoute } from "../app/api/sales/sos-dashboard/route.ts";
import { distributorFilterForEngine, MASKED_SOURCE_DISTRIBUTORS, MASKED_SOURCE_LABEL } from "../src/lib/sales/closing-source-mask.ts";
import type { SosDashboardData } from "../src/lib/sales/sos-dashboard.ts";
import { runSosMonthlyClosingReportCheck, splitReportCopies } from "../src/lib/sales/sos-report-delivery.ts";
import { stripComments } from "./support/comment-strip.ts";
import { DEV_AUTH_ENV, outboundCalls, RATE_LIMIT_ALLOWS, withPostgrestStandIn, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * THE ADMIN SOURCE OF SALES NAMES THE MASKED DISTRIBUTOR TO THE SUPER ADMIN ALONE, AND NO FIGURE MOVES FOR ANYONE.
 *
 * The portal's half is tests/portal-sos-source-mask.test.ts. This half carries more of it — the movers and per-code
 * changes against last month and last year, the leaf rows under the workbook — and was never masked until 24 Dec 2026.
 *
 * Nothing here reads a list of fields. The whole answer, the whole workbook and the whole attachment are searched, and
 * the Super Admin's own copy says what the masked one must be: the same thing with the name taken off.
 */

const [MASKED] = [...MASKED_SOURCE_DISTRIBUTORS];
/** Made up, so nothing can pass by knowing the real name: the mask has only the code to go by. */
const MASKED_NAME = "Unnamed Trading Co";
const MONTH = "2026-06";
/** Month → what each distributor sold: a gainer on last month, a decliner on last year, so both lists hold it. */
const SOLD: Record<string, Record<string, number>> = {
  "2025-06": { [MASKED]: 900, IS: 100 },
  "2026-05": { [MASKED]: 500, IS: 200 },
  [MONTH]: { [MASKED]: 700, IS: 300 },
};

const READERS = [
  { email: "reader.one@satopharma.com", hr_id: "TEST-SA", role: "Super Admin" },
  { email: "reader.two@satopharma.com", hr_id: "TEST-CEO", role: "CEO" },
  { email: "reader.three@satopharma.com", hr_id: "TEST-SA-2", role: "Super Admin" },
];

function database(more: Partial<StandIn> = {}): StandIn {
  const customer = (client_code: string, client_name: string, distributor_code: string, value: number) => ({
    area_code: "CA1", client_code, client_name, distributor_code, region_code: "CA", units: 1, value,
  });
  return {
    rpc: {
      ...RATE_LIMIT_ALLOWS,
      phx_exec_customers: () => [customer("C1", "Pharmacy One", MASKED, 500), customer("C2", "Pharmacy Two", "IS", 200)],
      phx_exec_distributor_product: (args) =>
        Object.entries(SOLD[String(args.p_period)] ?? {}).map(([distributor_code, value]) => ({
          area_code: "CA1", distributor_code, official_line: "Pedia", product_code: "P1", product_name: "P1", region_code: "CA", units: value / 10, value,
        })),
    },
    tables: {
      app_auth_users: READERS.map(({ hr_id, role }) => ({ hr_id, is_active: true, login_id: hr_id, role })),
      email_template_recipient_rules: [],
      email_templates: [{
        body_html: "{{detailsTable}}", body_text: "{{detailsTableText}}", is_active: true, subject: "{{subject}}",
        template_key: "sos_executive_report", template_name: "Source of Sales Executive Report",
      }],
      employees: READERS.map(({ email, hr_id }) => ({ employment_status: "active", full_name: hr_id, hr_id, work_email: email })),
      monthly_closing_publications: [{
        line: "Pedia", normalized_line: "pedia", period: MONTH, published_at: "2026-07-04T10:00:00Z", published_by: "TEST-SA", unpublished_at: null,
      }],
      notification_outbox: [],
      source_of_sales_areas: [{ active: true, area_code: "CA1", area_name: "Nasr City", region_code: "CA" }],
      source_of_sales_distributors: [
        { active: true, distributor_code: "IS", distributor_name: "Ibn Sina" },
        { active: true, distributor_code: MASKED, distributor_name: MASKED_NAME },
      ],
      source_of_sales_import_batches: Object.entries(SOLD).flatMap(([period, sold]) =>
        Object.keys(sold).map((distributor_code) => ({ distributor_code, id: `${period}-${distributor_code}`, period, status: "validated" }))),
      source_of_sales_products: [{ active: true, factory_price: 10, line: "Pedia", product_code: "P1", product_name: "P1" }],
      source_of_sales_regions: [{ active: true, region_code: "CA", region_name: "Cairo" }],
    },
    unknownRpc: () => ({ body: [], status: 200 }),
    ...more,
  };
}

const as = (role: string, path: string) =>
  new Request(`http://localhost:3000${path}`, { headers: { host: "localhost:3000", "x-phoenix-hr-id": "TEST-1", "x-phoenix-role": role } });
const inMemory = (body: () => Promise<void>) => withPostgrestStandIn(database(), body, { env: DEV_AUTH_ENV });

/** The words that give it away, wherever they sit: the stored name, or the code on its own. */
const namesIt = (text: string) => text.includes(MASKED_NAME) || new RegExp(`\\b${MASKED}\\b`).test(text);
const nameTakenOff = (text: string) => text.replaceAll(MASKED_NAME, MASKED_SOURCE_LABEL).replace(new RegExp(`\\b${MASKED}\\b`, "g"), MASKED_SOURCE_LABEL);

async function answered(role: string, query = `?period=${MONTH}`): Promise<{ data: SosDashboardData; text: string }> {
  const response = await dashboardRoute(as(role, `/api/sales/sos-dashboard${query}`));
  const text = await response.text();
  assert.equal(response.status, 200, `${role}: ${text.slice(0, 300)}`);
  return { data: (JSON.parse(text) as { data: SosDashboardData }).data, text };
}

async function theAnswerNamesItToSuperAdminOnly() {
  await inMemory(async () => {
    const shown = await answered("Super Admin");
    // It is really there to hide, in every place an admin answer holds a distributor.
    assert.equal(shown.data.byDistributor[0].label, MASKED_NAME);
    assert.equal(shown.data.topCustomers[0].distributor, MASKED_NAME);
    assert.equal(shown.data.momComparison?.movers.distributors.gainers.find((row) => row.code === MASKED)?.label, MASKED_NAME);
    assert.equal(shown.data.yoyComparison?.movers.distributors.decliners.find((row) => row.code === MASKED)?.label, MASKED_NAME);
    assert.ok(MASKED in (shown.data.momComparison?.deltaPctByCode.distributors ?? {}), "and as a KEY of the per-code changes");

    // 🔴 The whole answer, for every kind of reader: a new field that carries it fails here.
    for (const role of ["CEO", "SFE Manager", "Marketing Manager", "Finance Manager", "National Sales Manager", "District Manager"]) {
      const { text } = await answered(role);
      assert.ok(!namesIt(text), `${role} is never sent the name or the code`);
    }

    // 🔴 No figure moves: the CEO's answer IS the Super Admin's with the name taken off, less the filter option and the
    // customer rows, which are nothing but identity.
    const expected = JSON.parse(nameTakenOff(JSON.stringify(shown.data))) as SosDashboardData;
    expected.filters.distributors = expected.filters.distributors.filter((option) => option.code !== MASKED_SOURCE_LABEL);
    expected.topCustomers = expected.topCustomers.filter((row) => row.distributorCode !== MASKED_SOURCE_LABEL);
    assert.deepEqual((await answered("CEO")).data, expected);
    assert.deepEqual(expected.topCustomers.map((row) => row.name), ["Pharmacy Two"]);
  });
}

async function theFilterLosesTheOptionAndNotTheMoney() {
  const total = async (role: string, distributors: string) =>
    (await answered(role, `?period=${MONTH}&distributors=${encodeURIComponent(distributors)}`)).data.summary.totalValue;
  await inMemory(async () => {
    // "Exclude" sends what is left over. A masked reader's options no longer hold it, so the screen adds the label.
    assert.equal(await total("CEO", `IS,${MASKED_SOURCE_LABEL}`), 1000, "the money the reader never excluded is still in his view");
    assert.equal(await total("Super Admin", `IS,${MASKED_SOURCE_LABEL}`), 300, "a reader whose own list names it left it out himself");
    assert.equal(await total("CEO", MASKED_SOURCE_LABEL), 700, "every named distributor excluded leaves the unnamed one");
    assert.equal(await total("Super Admin", MASKED_SOURCE_LABEL), 1000, "and to a Super Admin the label is no filter at all");
    // The code itself typed into the address: its figures alone would say whose they are.
    assert.equal(await total("CEO", MASKED), 0);
    assert.equal(await total("Super Admin", MASKED), 700);
  });
  assert.deepEqual(distributorFilterForEngine([`SOS_${MASKED}`], { role: "CEO", scope: "company" }), [MASKED_SOURCE_LABEL], "nor under the marketing desk's prefix");

  const screen = stripComments(readFileSync("src/components/sales/sos-dashboard-impl.tsx", "utf8"));
  assert.match(
    screen,
    /if \(distMode === "exclude" && filters\.distributors\.length > 0\) dist\.push\(MASKED_SOURCE_LABEL\);/,
    "the screen sends the label with every exclusion",
  );
  assert.match(screen, /onClick=\{masked \? undefined : \(\) => handleRowClick\("distributors", row\.code\)\}/, "and the unnamed row opens nothing");
  assert.doesNotMatch(screen, /closing-source-mask/, "the browser is handed the label, never the module that says who is hidden");
}

/** Every XML part of the package: the hidden Data sheet, the formulas, the chart caches, the document properties. */
async function everyPart(file: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(file);
  const parts = await Promise.all(Object.values(zip.files).filter((part) => /\.(xml|rels)$/.test(part.name)).map((part) => part.async("string")));
  assert.ok(parts.length > 30, "the whole package was read");
  return parts.join("\n");
}

/** sheet!cell → its value or formula, as text. */
async function cells(file: Buffer): Promise<Map<string, string>> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(file as unknown as ArrayBuffer);
  const out = new Map<string, string>();
  for (const sheet of workbook.worksheets) {
    sheet.eachRow((row) => row.eachCell((cell) => {
      const text = cell.formula ? `=${cell.formula}` : String(cell.value ?? "");
      out.set(`${sheet.name}!${cell.address}`, text.replace(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?/g, "<now>"));
    }));
  }
  return out;
}

async function sameFiguresWithoutTheName(shown: Buffer, masked: Buffer) {
  assert.ok(namesIt(await everyPart(shown)), "the Super Admin's workbook still names it");
  assert.ok(!namesIt(await everyPart(masked)), "the name and the code are in no part of a masked reader's workbook, the hidden sheet included");

  const before = await cells(shown);
  const after = await cells(masked);
  // A customer row names whose book it is, so that one sheet loses a row; nothing on it is added up.
  const compared = [...before].filter(([address]) => !address.startsWith("Top Customers!"));
  assert.ok(compared.length > 500, "every sheet was compared");
  for (const [address, value] of compared) assert.equal(after.get(address), nameTakenOff(value), `${address} is the same figure or formula`);

  // The formulas add up the hidden sheet, so its rows are relabelled and never removed: what the label matches there
  // is the whole of what the Distributors row shows, and the sheet still adds to the total.
  const dataRows = [...after].filter(([address]) => /^Data!B\d+$/.test(address) && address !== "Data!B1");
  const worth = (rows: typeof dataRows) => rows.reduce((sum, [address]) => sum + Number(after.get(address.replace("!B", "!M"))), 0);
  assert.equal(worth(dataRows.filter(([, code]) => code === MASKED_SOURCE_LABEL)), 700);
  assert.equal(worth(dataRows), 1000);
  assert.ok([...after.values()].some((text) => text.startsWith("=SUMIFS(") && text.includes(`"${MASKED_SOURCE_LABEL}"`)), "and a live formula asks for that label");
}

async function theWorkbookNamesItToSuperAdminOnly() {
  const download = async (role: string, more = "") => {
    const response = await exportRoute(as(role, `/api/sales/sos-dashboard/export?period=${MONTH}${more}`));
    assert.equal(response.status, 200, `${role} gets the file`);
    return { file: Buffer.from(await response.arrayBuffer()), name: response.headers.get("content-disposition") ?? "" };
  };
  await inMemory(async () => {
    await sameFiguresWithoutTheName((await download("Super Admin")).file, (await download("CEO")).file);
    // The filter is printed on every sheet and in the file's name, so a typed code is not echoed back.
    const typed = await download("CEO", `&distributors=${MASKED}`);
    assert.ok(!namesIt(await everyPart(typed.file)) && !/qm/i.test(typed.name), `the file is not named after it: ${typed.name}`);
    await download("CEO", `&distributors=${encodeURIComponent(`IS,${MASKED_SOURCE_LABEL}`)}`);
  });
}

/** The monthly report, through the real check, template and sender. The provider is this file: nothing leaves. */
async function theEmailedReportIsOneCopyPerReader() {
  const provider = { answers: (_seen: Seen): number => 200 };
  const world = database({
    outbound: (seen) => {
      if (seen.target !== "api.resend.com" || seen.method !== "POST") return null;
      const status = provider.answers(seen);
      return { body: status === 200 ? { id: `message-${Math.random()}` } : { message: "refused", name: "validation_error" }, status };
    },
  });
  // Everyone the provider is told to deliver to: with two people on one email, a shared mailbox joins them.
  const sentTo = (seen: Seen) => {
    const { bcc, cc, to } = seen.body as { bcc?: string[]; cc?: string[]; to: string | string[] };
    return [to, cc ?? [], bcc ?? []].flat().join(",");
  };
  const morning = async () => {
    const results: Array<Awaited<ReturnType<typeof runSosMonthlyClosingReportCheck>>> = [];
    const calls = await withPostgrestStandIn(world, async () => {
      results.push(await runSosMonthlyClosingReportCheck());
    }, {
      env: {
        APP_ENV: "test", BREVO_API_KEY: "", EMAIL_NOTIFICATIONS_ENABLED: "true", PHOENIX_EMAIL_DELIVERY_MODE: "live", PHOENIX_EMAIL_FORCE_TESTING: "false",
        PHOENIX_EMAIL_TEST_RECIPIENTS: "", RESEND_API_KEY: "test-provider-key", RESEND_API_KEY_SALES: "", TELEGRAM_BOT_TOKEN: "",
      },
    });
    const emails = outboundCalls(calls).filter((call) => call.target === "api.resend.com" && call.method === "POST");
    return { emails, result: results[0] };
  };
  const markers = () => world.tables.notification_outbox.map((row: Row) => String(row.dedupe_key)).filter((key) => key.startsWith("sos-bi-report:")).sort();

  // The second email is refused: the first is on record as gone, and the month is not.
  provider.answers = (seen) => (sentTo(seen).includes("reader.two") ? 422 : 200);
  const first = await morning();
  assert.deepEqual(markers(), [`sos-bi-report:${MONTH}:reader.one@satopharma.com`], `${JSON.stringify(first.result)}`);

  provider.answers = () => 200;
  const second = await morning();
  assert.deepEqual(
    second.emails.map(sentTo), ["reader.two@satopharma.com", "reader.three@satopharma.com"],
    "the next day finishes the month, one address to an email, and mails nobody twice",
  );
  assert.deepEqual(second.result.sentPeriods, [MONTH]);
  assert.ok(markers().includes(`sos-bi-report:${MONTH}`));
  assert.equal((await morning()).emails.length, 0, "and a month that is done is done");

  const workbookOf = (emails: Seen[], reader: string) => {
    const email = emails.find((call) => sentTo(call).includes(reader));
    assert.ok(email, `${reader} was written to`);
    const [attached] = (email.body as { attachments: Array<{ content: string }> }).attachments;
    assert.ok(!namesIt(JSON.stringify({ ...(email.body as object), attachments: [] })), "the email's own words never name it");
    return Buffer.from(attached.content, "base64");
  };
  await sameFiguresWithoutTheName(workbookOf(first.emails, "reader.one"), workbookOf(second.emails, "reader.two"));
  assert.ok(namesIt(await everyPart(workbookOf(second.emails, "reader.three"))), "a second Super Admin reads the name too");

  // Two accounts behind one address: it gets the copy both may read.
  assert.deepEqual(
    splitReportCopies([
      { email: "a@x", role: "Super Admin" }, { email: "b@x", role: "Super Admin" }, { email: "b@x", role: "CEO" }, { email: "c@x", role: "CEO" }, { email: "c@x", role: "Super Admin" },
    ]).map(({ email, viewer }) => [email, viewer.role]),
    [["a@x", "Super Admin"], ["b@x", "CEO"], ["c@x", "CEO"]],
  );
}

/**
 * The engine answers with every name on it, so this is the list of who reads it. A new caller lands here red, and is
 * either masked on the way out or written down with why nobody but the Super Admin sees what it read.
 */
function everyCallerMasksWhatItHandsOver() {
  const NOT_HANDED_OVER: Record<string, string> = {
    "src/lib/sales/portal-sos-dashboard.ts": "the portal wrapper: masked by maskPortalSosDashboard after its own comparison (tests/portal-sos-source-mask.test.ts)",
    "src/lib/reconciliation/checks/crm-sales.ts": "the nightly checks: a problem is written for the System Audit",
    "src/lib/sales/sos-report-delivery.ts": "the monthly report: the Super Admin's own copy, and a masked one, held by the test above",
  };
  const callers: string[] = [];
  const walk = (folder: string) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.tsx?$/.test(entry.name)) {
        const source = readFileSync(path, "utf8");
        if (!source.includes("getSosDashboard(")) continue;
        const calls = stripComments(source).match(/(?<!function )\bgetSosDashboard\(/g)?.length ?? 0;
        const masked = stripComments(source).match(/maskAdminSosDashboard\(\s*await getSosDashboard\(/g)?.length ?? 0;
        if (calls === 0) continue;
        const name = relative(".", path).replaceAll("\\", "/");
        callers.push(name);
        if (!NOT_HANDED_OVER[name]) assert.equal(masked, calls, `${name} hands over an answer that names the masked distributor`);
      }
    }
  };
  walk("app");
  walk("src");
  for (const name of ["app/(admin)/sales/page.tsx", "app/api/sales/sos-dashboard/route.ts", "app/api/sales/sos-dashboard/export/route.ts", ...Object.keys(NOT_HANDED_OVER)]) {
    assert.ok(callers.includes(name), `${name} still reads the engine, so this list is about the real callers`);
  }
}

export async function runAdminSosSourceMaskTests() {
  everyCallerMasksWhatItHandsOver();
  await theAnswerNamesItToSuperAdminOnly();
  await theFilterLosesTheOptionAndNotTheMoney();
  await theWorkbookNamesItToSuperAdminOnly();
  await theEmailedReportIsOneCopyPerReader();
}
