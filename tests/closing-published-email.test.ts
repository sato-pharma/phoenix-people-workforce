import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import {
  closingEmailDressFor,
  closingEmailMastheadPath,
  closingEmailMastheadUrl,
  dressedClosingEmailLines,
  renderClosingLedger,
} from "../src/emails/closing-published-email.ts";
import { sanitizeEmailTemplateHtml } from "../src/lib/email/email-safety.ts";
import { renderEmailTemplate, type EmailTemplateDefinition } from "../src/lib/email-templates/service.ts";
import { closingPublishEmailRouting } from "../src/lib/sales/closing-publish-notification.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * THE "MONTHLY CLOSING PUBLISHED" EMAIL WEARS ITS LINE'S IDENTITY, AND REACHES ITS Cc LIST.
 *
 * Owner, 4 Dec 2026, holding the closing email on his phone: "the fired email needs a … premium
 * polish". The same evening proved two more things this file pins:
 *
 *  1. THE Cc LIST NEVER RECEIVED IT. A templated email with more than one person in To is fanned
 *     out to Bcc behind one neutral address, and that fan-out sets Cc to nothing — so the seven
 *     people copied on the November Anti Infective notice got no email at all.
 *  2. A RENDER THAT LOOKS RIGHT IN A TEST CAN BE THE STUB. The test loader swaps the shared email
 *     layout for a stub that renders a bare <h1>; the dressed email imports nothing from it, so
 *     what is asserted below is the real document a recipient opens.
 *
 * Every render goes through renderEmailTemplate with the template's REAL default wording, read from
 * service.ts, so the ledger passes through the real sanitizer exactly as a send does.
 */

const CTA = "https://phoenix-hr.satopharma.com/api/sales/monthly-closing/go?line=Anti+Infective&period=2026-11";

/** The shipped default for this key, read from source (the record is not exported). */
function shippedDefault(): EmailTemplateDefinition {
  const source = readFileSync("src/lib/email-templates/service.ts", "utf8");
  const start = source.indexOf("\n  monthly_closing_published: {\n");
  assert.notEqual(start, -1, "service.ts keeps a default for monthly_closing_published");
  const block = source.slice(start, source.indexOf("\n  },\n", start));
  const field = (name: string): string => {
    const match = new RegExp(`^ {4}${name}: (".*"),$`, "m").exec(block);
    assert.ok(match, `the default declares ${name}`);
    return JSON.parse(match[1]) as string;
  };
  return {
    bodyHtml: field("bodyHtml"),
    bodyText: field("bodyText"),
    closingText: field("closingText"),
    description: field("description"),
    greeting: field("greeting"),
    isActive: true,
    previewText: field("previewText"),
    subject: field("subject"),
    templateKey: "monthly_closing_published",
    templateName: field("templateName"),
  };
}

function renderFor(line: string, template = shippedDefault()) {
  const dress = closingEmailDressFor(line);
  const rows = [
    { label: "Line", value: line },
    { label: "Period", value: "November 2026" },
    { label: "Published at", value: "4 Dec 2026, 8:12 PM" },
  ];
  return renderEmailTemplate(template, {
    ctaLabel: "Open the closing",
    ctaUrl: CTA,
    detailsTable: dress ? renderClosingLedger(dress, rows) : "<table><tr><td>plain</td></tr></table>",
    detailsTableText: rows.map((row) => `${row.label}: ${row.value}`).join("\n"),
    line,
    periodLabel: "November 2026",
    subject: `${line} — November 2026 Monthly Closing Published`,
    summary: `The November 2026 Monthly Closing for ${line} has been published.`,
  });
}

/** Width and height from a baseline or progressive JPEG's SOF marker. */
function jpegSize(bytes: Buffer): { width: number; height: number } {
  assert.equal(bytes[0], 0xff);
  assert.equal(bytes[1], 0xd8, "a JPEG starts FF D8");
  let offset = 2;
  while (offset < bytes.length) {
    assert.equal(bytes[offset], 0xff, "every JPEG segment starts FF");
    const marker = bytes[offset + 1];
    const length = bytes.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xc3) {
      return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  throw new Error("no SOF marker");
}

export function runClosingPublishedEmailTests() {
  // ── The dress resolves from however the line is written ────────────────────────────────────
  for (const spelling of ["Anti Infective", " anti infective ", "ANTI_INFECTIVE", "anti-infective"]) {
    assert.equal(closingEmailDressFor(spelling)?.key, "anti_infective", `"${spelling}" is the Anti Infective line`);
  }
  assert.equal(closingEmailDressFor("CNS")?.key, "cns");
  assert.equal(closingEmailDressFor("Pedia")?.key, "pedia");
  for (const undressed of ["Head Office", "Cardio Line", "", null]) {
    assert.equal(closingEmailDressFor(undressed), null, `"${undressed}" has no identity, so it keeps the shared layout`);
  }

  // ── Each dressed line renders the REAL dressed document ────────────────────────────────────
  for (const line of ["Anti Infective", "CNS", "Pedia"]) {
    const dress = closingEmailDressFor(line)!;
    const { html } = renderFor(line);

    assert.ok(html.startsWith("<!doctype html>") && html.includes('class="cp-shell"'), `${line}: the dressed layout, not the shared one and not the test stub`);
    assert.ok(
      html.includes(`src="https://phoenix-hr.satopharma.com/brand/closing-email/${dress.key.replace("_", "-")}.jpg"`),
      `${line}: the masthead is the line's own picture, on the public production domain`,
    );
    assert.equal(closingEmailMastheadUrl(dress), `https://phoenix-hr.satopharma.com/${closingEmailMastheadPath(dress).replace(/^public\//, "")}`);
    assert.match(html, new RegExp(`alt="Sato Pharma · ${line} · Monthly closing published"`), `${line}: an image-blocked inbox still reads the line`);
    assert.match(html, /<h1 class="cp-month"[^>]*>November 2026<\/h1>/, `${line}: the month is TEXT, set as the headline — never baked into the picture`);
    assert.ok(html.includes(`href="${CTA.replace(/&/g, "&amp;")}"`), `${line}: the button opens the go-route, which sends each person to their own page`);
    assert.ok(html.includes(">OPEN THE CLOSING</a>"), `${line}: the button says what it opens`);
    assert.ok(html.includes(`bgcolor="${dress.field}"`), `${line}: the button and the masthead cell wear the line's field colour`);
    assert.ok(html.includes(dress.seamLeft) && html.includes(dress.seamRight), `${line}: the seam is the identity's own two colours`);
    assert.match(html, /<meta name="color-scheme" content="light only"/, `${line}: light only, so a phone in dark mode does not invert the identity`);
    assert.ok(html.includes("Dear " + line + " Leaders,"), `${line}: the template's own greeting is kept (the owner-approved wording)`);

    // The owner's standing rule: square, flat, nothing that looks machine-made.
    for (const forbidden of ["border-radius", "box-shadow", "linear-gradient", "radial-gradient", "text-shadow", "@keyframes"]) {
      assert.ok(!html.includes(forbidden), `${line}: the closing email carries no ${forbidden}`);
    }

    // The ledger reached the email through the template body, so it passed the sanitizer: the
    // rule cells (bgcolor) and the label styling must have survived it.
    assert.ok(html.includes("PUBLISHED AT"), `${line}: the ledger's labels survived the sanitizer, upper-cased in code`);
    assert.ok(html.includes("4 Dec 2026, 8:12 PM"), `${line}: the publish time is in the ledger`);
    assert.match(
      html,
      new RegExp(`<td colspan="2" bgcolor="${dress.field}" style="padding:1px 0 0;background-color:${dress.field};font-size:1px;line-height:1px">`),
      `${line}: the ledger's top rule survived the sanitizer as a cell of its own`,
    );
    assert.ok(html.includes("letter-spacing:2px"), `${line}: the ledger's small capitals kept their spacing`);
  }

  // ── The ledger loses NOTHING to the sanitizer ──────────────────────────────────────────────
  const ledger = renderClosingLedger(closingEmailDressFor("CNS")!, [
    { label: "Line", value: "CNS" },
    { label: "Period", value: "November 2026" },
  ]);
  const cleaned = sanitizeEmailTemplateHtml(ledger);
  const rowCount = (markup: string) => markup.split("<tr>").length - 1;
  assert.equal(rowCount(cleaned), rowCount(ledger), "every rule row and every data row survives");
  assert.equal(cleaned.split("bgcolor=").length, ledger.split("bgcolor=").length, "every rule keeps its bgcolor (Outlook reads only the attribute)");
  for (const style of ["padding:15px 16px 15px 0", "padding:15px 0", "padding:1px 0 0", "font-size:11px", "text-align:right"]) {
    assert.ok(cleaned.includes(style), `the sanitizer keeps "${style}"`);
  }
  assert.equal(renderClosingLedger(closingEmailDressFor("CNS")!, [{ label: "Line", value: "  " }]), "", "a ledger of blank values renders nothing");

  // ── An undressed line, and every other template, keep the shared layout ───────────────────
  assert.ok(!renderFor("Cardio Line").html.includes("cp-shell"), "a line with no identity keeps the shared Phoenix layout");
  const otherTemplate = { ...shippedDefault(), templateKey: "weekly_sales_uploaded" } as EmailTemplateDefinition;
  assert.ok(!renderFor("Anti Infective", otherTemplate).html.includes("cp-shell"), "only the closing-published template is dressed");

  // ── Every dressed line's masthead is committed, at email size and weight ──────────────────
  assert.deepEqual(dressedClosingEmailLines(), ["anti_infective", "cns", "pedia"]);
  for (const key of dressedClosingEmailLines()) {
    const dress = closingEmailDressFor(key)!;
    const bytes = readFileSync(resolve(process.cwd(), closingEmailMastheadPath(dress)));
    assert.deepEqual(jpegSize(bytes), { width: 1200, height: 520 }, `${key}: rendered at twice the 600 × 260 it is shown at`);
    assert.ok(bytes.length > 20_000 && bytes.length < 150_000, `${key}: a real render, light enough for a phone on data (${bytes.length} bytes)`);
  }

  // ── The Cc roster rides in Bcc ─────────────────────────────────────────────────────────────
  const routing = closingPublishEmailRouting({
    to: [{ email: "dm1@satopharma.com" }, { email: "rep1@satopharma.com" }],
    cc: [{ email: "nsm@satopharma.com" }, { email: "Finance@satopharma.com" }, { email: "REP1@satopharma.com" }, { email: " " }],
    bcc: [{ email: "owner@satopharma.com" }, { email: "finance@satopharma.com" }],
  });
  assert.deepEqual(routing.to, ["dm1@satopharma.com", "rep1@satopharma.com"], "To stays the line");
  assert.deepEqual(routing.cc, [], "nothing is left in Cc, where the fan-out would drop it");
  assert.deepEqual(
    routing.bcc,
    ["nsm@satopharma.com", "Finance@satopharma.com", "owner@satopharma.com"],
    "the Cc roster joins the Bcc roster; anyone already in To, or listed twice, is copied once (case ignored)",
  );
  assert.equal(routing.replaceRecipients, true, "who receives a closing is decided by the publish, not by the template's recipient rules");

  // Run the routing through the fan-out exactly as send-phoenix-email.ts does it, and count heads.
  const fannedBcc = new Set([...routing.to, ...routing.bcc].map((email) => email.toLowerCase()));
  for (const person of ["dm1", "rep1", "nsm", "finance", "owner"]) {
    assert.ok(fannedBcc.has(`${person}@satopharma.com`), `${person} still receives the email after the fan-out`);
  }

  // And the sender really uses it, and dresses its details only for a dressed line.
  const notifier = stripComments(readFileSync("src/lib/sales/closing-publish-notification.ts", "utf8"));
  assert.match(notifier, /overrides:\s*closingPublishEmailRouting\(\{\s*bcc,\s*cc,\s*to\s*\}\)/, "the publish notice routes through closingPublishEmailRouting");
  assert.match(notifier, /detailsTable:\s*dress\s*\?\s*renderClosingLedger\(dress,\s*metadataRows\)/, "a dressed line's details are the flat ledger");
}
