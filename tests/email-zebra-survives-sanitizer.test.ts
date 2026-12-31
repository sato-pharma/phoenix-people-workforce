import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { breakLongLinks, escapeWithJointBreaks } from "@/emails/joint-breaks.ts";
import { renderSatoslimDailyEmailHtml, renderSatoslimReportBlocks, SATOSLIM_RETURNS_REMINDER_BAND } from "@/emails/satoslim-daily-email.ts";
import { renderCeoEmail } from "@/lib/ceo-email/render.ts";
import { sanitizeEmailTemplateHtml } from "@/lib/email/email-safety.ts";
import { EXPIRY_EMAIL_COLUMNS, REORDER_EMAIL_COLUMNS } from "@/lib/production-planning/strings.ts";
import { renderSatoEmail } from "@/lib/sato-email/render.ts";

/**
 * The zebra striping has to survive the SANITIZER, not just be emitted.
 *
 * Most emails reach a recipient with their summary table inlined into the template body as the
 * {{detailsTable}} token, and the whole interpolated body then goes through
 * sanitizeEmailTemplateHtml. The striping was lost there twice over: the layout wrote the
 * `background` shorthand, which is not in allowedStyles (only `background-color` is), and
 * `bgcolor` was not on the allow-list for a table cell. Both were dropped silently — the table
 * still rendered, just flat — and the token's own description still called it
 * "a premium zebra-striped label/value summary table".
 *
 * Measured on the rendered artifact 2026-09-10: of 10 alternate-row colour references emitted,
 * 10 reached the sanitizer and 0 came out.
 *
 * The first half below is behavioural against the real sanitizer. The second is a source check,
 * because the layout is a .tsx file that this runner cannot import — tests/stubs substitutes a
 * plain-string stand-in for it, and asserting on the stub would prove nothing about the email.
 */
export function runEmailZebraSurvivesSanitizerTests() {
  // --- The sanitizer must keep both striping mechanisms --------------------------------
  const striped =
    '<table width="100%"><tbody>' +
    '<tr bgcolor="#ffffff"><td bgcolor="#ffffff" style="background-color:#ffffff;padding:16px">Line</td>' +
    '<td bgcolor="#ffffff" style="background-color:#ffffff;padding:16px">Pedia</td></tr>' +
    '<tr bgcolor="#f1f5f9"><td bgcolor="#f1f5f9" style="background-color:#f1f5f9;padding:16px">Distributor</td>' +
    '<td bgcolor="#f1f5f9" style="background-color:#f1f5f9;padding:16px">Ibn Sina</td></tr>' +
    "</tbody></table>";

  const clean = sanitizeEmailTemplateHtml(striped);
  const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;

  assert.ok(
    count(clean, "#f1f5f9") > 0,
    "the alternate row colour must survive sanitising — without it every details table renders flat",
  );
  assert.equal(
    count(clean, "#f1f5f9"),
    count(striped, "#f1f5f9"),
    "every alternate-row reference must survive, not merely some",
  );
  assert.ok(
    count(clean, 'bgcolor="#f1f5f9"') > 0,
    "bgcolor must survive on a cell — Outlook's Word engine ignores CSS backgrounds, so it is what stripes the row there",
  );
  assert.ok(
    count(clean, "background-color:#f1f5f9") > 0,
    "the background-color declaration must survive for every client that does honour CSS",
  );

  // The shorthand is still NOT allowed, which is exactly why the layout must not write it.
  const shorthand = sanitizeEmailTemplateHtml('<td style="background:#f1f5f9;padding:16px">x</td>');
  assert.ok(
    !shorthand.includes("#f1f5f9"),
    "the `background` shorthand is still dropped — this is the trap the layout must avoid, not a regression",
  );

  // --- The layout must emit what the sanitizer allows -----------------------------------
  const layout = readFileSync("src/emails/phoenix-email-layout.tsx", "utf8");
  assert.ok(
    !/style="padding:16px 20px;background:\$\{rowBg\}/.test(layout),
    "the metadata cells must not write the `background` shorthand — the sanitizer drops it",
  );
  const metadataTable = layout.slice(
    layout.indexOf("export function renderPhoenixMetadataTable("),
    layout.indexOf("export function renderPhoenixMetadataTableText("),
  );
  assert.equal(
    metadataTable.split("background-color:${rowBg}").length - 1,
    2,
    "both metadata cells (label and value) must set background-color from the row colour",
  );
  assert.ok(
    layout.includes('bgcolor="${rowBg}"'),
    "the rows must keep their bgcolor attribute for the clients that ignore CSS",
  );

  // --- The COLUMNAR grid, added 2026-10-09, is held to exactly the same two mechanisms ---
  //
  // It carries the production planner's reorder and expiry alarms, which reach their four readers
  // through a stored template body — so it is sanitised on the same path, and a `background`
  // shorthand or a dropped bgcolor would flatten it the same way.
  const grid = layout.slice(
    layout.indexOf("export function renderPhoenixDataGrid("),
    layout.indexOf("export function renderPhoenixDataGridText("),
  );
  assert.ok(grid.length > 0, "renderPhoenixDataGrid must still exist — the two alarm emails render through it");
  assert.ok(
    !/style="[^"]*background:/.test(grid),
    "the grid must not write the `background` shorthand anywhere — the sanitizer drops it",
  );
  assert.equal(
    grid.split("background-color:${rowBg.css}").length - 1,
    2,
    "the grid's body cell, and the sentence drawn under a row, must each set background-color from the row's own tint",
  );
  assert.ok(
    grid.includes('bgcolor="${rowBg.attr}"'),
    "the grid's rows and cells must keep an OPAQUE bgcolor attribute — it is all Outlook's Word engine reads",
  );
  assert.ok(
    grid.includes("${hairline}") && !grid.includes("border-bottom:"),
    "the grid must draw its hairlines with `border`, not `border-bottom` — border-bottom is not an allowed style",
  );
  // 🔴 The grid may not declare its own text colour: `.phoenix-text td, .phoenix-text span` carry
  // `color: … !important` in BOTH schemes and an inline declaration loses to them, while an inline
  // `!important` is dropped here (the value stops matching the pattern). Every fill is therefore a
  // translucent wash and the ink is inherited — a hard-coded colour would be a lie in one scheme.
  assert.ok(
    !/color:#[0-9a-f]{3,8}/i.test(grid),
    "the grid must not hard-code a text colour — the reader's colour scheme owns the ink",
  );
  assert.ok(
    /rgba\(/.test(grid),
    "the grid's fills must be translucent, so they read on a white body and on a dark one",
  );
  // And the two dark-mode blocks must re-tint by the bgcolor ATTRIBUTE, because class is stripped.
  for (const selector of ['tr[bgcolor="#ffffff"]', 'td[bgcolor="#f1f5f9"]', 'th[bgcolor="#e2e8f0"]']) {
    assert.equal(
      layout.split(selector).length - 1,
      2,
      `both dark-mode blocks must re-tint ${selector} — a sanitised table has no class left to match`,
    );
  }
  const translucent = sanitizeEmailTemplateHtml(
    '<td bgcolor="#f1f5f9" style="background-color:rgba(100,116,139,0.10);border:1px solid rgba(100,116,139,0.35)">x</td>',
  );
  assert.ok(translucent.includes("rgba(100,116,139,0.10)"), "a translucent fill must survive sanitising");
  assert.ok(translucent.includes("border:1px solid rgba(100,116,139,0.35)"), "a translucent border must survive too");
  for (const dropped of ["text-transform", "vertical-align", "white-space", "border-radius", "box-shadow"]) {
    assert.ok(!grid.includes(dropped), `the grid writes ${dropped}, which the sanitizer drops — it must not rely on it`);
  }

  // And behaviourally: a HEADER row has to survive, or the columns lose their headings.
  const headed = sanitizeEmailTemplateHtml(
    '<table width="100%"><thead><tr bgcolor="#e2e8f0">' +
      '<th bgcolor="#e2e8f0" style="background-color:rgba(100,116,139,0.18);border:1px solid rgba(100,116,139,0.35);padding:10px 12px;text-align:right">HELD NOW</th>' +
      "</tr></thead><tbody><tr><td>x</td></tr></tbody></table>",
  );
  assert.ok(headed.includes("HELD NOW"), "a column heading must survive sanitising");
  assert.ok(headed.includes("background-color:rgba(100,116,139,0.18)"), "the header band's fill must survive");
  assert.ok(headed.includes('bgcolor="#e2e8f0"'), "the header band must keep its bgcolor for Outlook");
  assert.ok(headed.includes("text-align:right"), "a numeric column must keep its right alignment");

  // The sentence under a row crosses every column, and an Arabic one reads from the right.
  const under = sanitizeEmailTemplateHtml('<table><tr><td colspan="3" bgcolor="#f1f5f9"><div dir="rtl" style="text-align:right">x</div></td></tr></table>');
  assert.ok(under.includes('colspan="3"') && under.includes('dir="rtl"') && under.includes("text-align:right"), under);

  runEmailFitsAPhoneTests(layout);
}

/**
 * An email never runs off the side of a phone (owner, 2026-12-26).
 *
 * Measured in the Browser pane on six real layouts: at 360 px wide every one was 34 to 396 px wider
 * than the screen, because a label could not wrap and a long address, request ID or price could not
 * either. The same day the Gmail app was found to drop every one of those phone rules on a Sato
 * mailbox, so the emails were still up to 173 px too wide there: the account is in
 * docs/email-table-rendering.md, "In the Gmail app". The shared layout cannot be imported here, so its
 * source is read; the rest is behavioural.
 */
function runEmailFitsAPhoneTests(layout: string) {
  const plain = (value: string) => value;
  const address = "sample.person.abdelrahman@satopharma.com";
  const broken = escapeWithJointBreaks(address, plain);
  assert.equal(
    broken,
    "sample.<wbr />person.<wbr />abdelrahman@<wbr />satopharma.<wbr />com",
    "a long address may wrap after a dot or the @, and nowhere inside a name",
  );
  assert.equal(broken.replaceAll("<wbr />", ""), address, "the break marks add no character to the address");
  assert.equal(
    escapeWithJointBreaks("Medical Representative, Anti-Infective Line", plain),
    "Medical Representative, Anti-Infective Line",
    "ordinary words carry no break mark",
  );
  assert.equal(
    escapeWithJointBreaks("محافظة قنا، مركز نجع حمادى", plain),
    "محافظة قنا، مركز نجع حمادى",
    "Arabic words are left whole",
  );
  assert.equal(
    escapeWithJointBreaks("https://example.com/a?x=1&y=<b>", (piece) => piece.replace(/&/g, "&amp;").replace(/</g, "&lt;")),
    "https:/<wbr />/<wbr />example.<wbr />com/<wbr />a?<wbr />x=<wbr />1&amp;<wbr />y=<wbr />&lt;b>",
    "each piece is escaped after the split, so a break never lands inside an escaped character",
  );
  assert.equal(escapeWithJointBreaks(null, plain), "", "an empty value stays empty");
  assert.equal(
    sanitizeEmailTemplateHtml(`<td>${broken}</td>`),
    `<td>${broken}</td>`,
    "the break marks must come through the sanitizer whole, or a template email runs off the phone again",
  );

  assert.ok(
    /@media screen and \(min-width: 780px\) \{\s*\.phoenix-text wbr \{ display: none !important; \}/.test(layout),
    "on a computer the breaks are off — with them on, an address that fitted one line wrapped into two",
  );

  const block = (opening: string) => {
    const start = layout.indexOf(opening);
    assert.ok(start > 0, `the layout must keep its "${opening}" rules`);
    const end = layout.indexOf("\n      }\n", start);
    return layout.slice(start, end);
  };
  const phone = block("@media screen and (max-width: 640px) {");
  const computer = block("@media screen and (min-width: 641px) {");
  const rule = (rules: string, selector: string) => {
    const at = rules.indexOf(`${selector} {`);
    assert.ok(at >= 0, `the rules must cover ${selector}`);
    return rules.slice(at, rules.indexOf("}", at));
  };
  assert.ok(
    rule(phone, ".phoenix-metadata-cell").includes("display: block !important"),
    "a details table must stack on a phone whose mail app reads the rules",
  );
  const phoneRules = phone.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(
    !/:nth-|\[bgcolor\]/.test(phoneRules),
    "a phone rule must go by class — Yahoo Mail, where most readers are, reads neither :nth-child nor a bare [bgcolor]",
  );

  // 🔴 The Gmail app on a mailbox that is not Google's drops the whole <style> block, so what is inline is all
  // it reads: every inline space is the phone's, and the computer's comes back in the min-width rules.
  fitsAPhoneWithNoRuleAtAll("the shared layout", layout.slice(layout.indexOf("export function renderPhoenixMetadataTable(")));
  assert.ok(
    !/phoenix-metadata-cell[^>]*white-space:nowrap/.test(layout),
    "a label may not be held on one line inline — it was 115 px too wide in the Gmail app",
  );
  for (const [selector, declaration] of [
    [".phoenix-outer", "padding: 28px 14px"],
    [".phoenix-header", "padding: 30px 30px 28px"],
    [".phoenix-body", "padding: 26px 30px 30px"],
    [".phoenix-hero-cell", "padding: 18px 20px"],
    [".phoenix-metadata-cell", "padding: 16px 20px"],
    [".phoenix-metadata-cell.phoenix-muted", "white-space: nowrap"],
    [".phoenix-grid-heading, .phoenix-grid-cell", "padding: 10px 12px"],
  ]) {
    assert.ok(rule(computer, selector).includes(`${declaration} !important`), `a computer must get ${selector} its own ${declaration} back`);
  }
  for (const space of ["28px 14px", "30px 30px 28px", "26px 30px 30px", "18px 20px", "16px 20px", "10px 12px"]) {
    assert.ok(layout.includes(`mso-padding-alt:${space}`), `old Outlook reads no @media, so ${space} must stand in mso-padding-alt`);
  }
  assert.ok(
    /align="left"[\s\S]*phoenix-hero-value[\s\S]*align="right"[\s\S]*phoenix-hero-badge/.test(layout),
    "the headline figure and its badge are two tables, so the badge drops under it by itself when there is no room",
  );

  // The names those rules go by must come through the sanitizer, and no other name may.
  const named = sanitizeEmailTemplateHtml(
    '<table class="phoenix-metadata sneaky"><tbody><tr class="phoenix-metadata-row"><td class="phoenix-muted phoenix-metadata-cell" valign="top" ' +
      'style="padding:12px 10px;mso-padding-alt:16px 20px">Line</td><td class="sneaky" valign="javascript:x">CNS</td></tr></tbody></table>',
  );
  assert.ok(named.includes('<table class="phoenix-metadata">'), "the layout's own name stays, a stranger's goes");
  assert.ok(named.includes('class="phoenix-muted phoenix-metadata-cell"'), "a cell of a template's table keeps the name its phone rule goes by");
  assert.ok(!named.includes("sneaky") && !named.includes("javascript"), "nothing else rides in on class or valign");
  assert.ok(named.includes("mso-padding-alt:16px 20px") && named.includes('valign="top"'), "old Outlook's space and a level row come through");
  for (const name of ["phoenix-metadata-cell", "phoenix-muted", "phoenix-grid-heading", "phoenix-grid-cell", "phoenix-section-title"]) {
    assert.ok(new RegExp(`class="[^"]*\\b${name}\\b`).test(layout), `the layout still draws ${name}`);
    for (const tag of ["td", "p"]) {
      assert.ok(sanitizeEmailTemplateHtml(`<${tag} class="${name}">x</${tag}>`).includes(name), `${name} survives on a ${tag}`);
    }
  }

  // The three layouts this runner CAN draw, as the Gmail app shows them: with the <style> block gone.
  const table =
    '<table><thead><tr><th>Covered</th><th>A month</th></tr></thead><tbody><tr><td>Sample Person</td><td>EGP 385.17</td></tr></tbody></table>';
  const sato = renderSatoEmail({ bodyHtml: `<p>Hello,</p>${table}`, signOff: "Human Resources", subject: "Sample" }).html;
  const ceo = renderCeoEmail({
    bodyHtml: `<p>Hello,</p>${table}`,
    closing: "Sincerely",
    signature: { companyAr: "", companyEn: "Sato Pharma", fromDirectory: false, name: "Sample Name", titleAr: "", titleEn: "Sample Title" },
    subject: "Sample",
  }).html;
  const figures = [
    { label: "Orders", note: "12 more than the day before", value: "1,043" },
    { label: "Sales value", note: "EGP", value: "566,160" },
  ];
  const report = sanitizeEmailTemplateHtml(renderSatoslimReportBlocks({ figures, tables: [] }));
  const satoslim = (band?: typeof SATOSLIM_RETURNS_REMINDER_BAND) =>
    renderSatoslimDailyEmailHtml({ band, bodyHtml: report, closingText: "", greeting: "", periodLabel: "Today", previewText: "", subject: "Sample" });
  for (const [name, html] of [["the Sato letter", sato], ["the CEO letter", ceo], ["the Satoslim report", satoslim()], ["the returns reminder", satoslim(SATOSLIM_RETURNS_REMINDER_BAND)]]) {
    fitsAPhoneWithNoRuleAtAll(name, html.replace(/<style>[\s\S]*?<\/style>/, ""));
  }
  for (const letter of [sato, ceo]) {
    assert.match(letter, /@media only screen and \(min-width:621px\)\{[^@]*-pad\{padding:30px 34px !important\}[^@]*\.sato-cell\{padding:8px 11px !important;font-size:15px/, "a computer gets the letter's own spaces back");
  }
  assert.match(satoslim(), /min-width: 641px\) \{[^@]*\.ss-pad \{ padding-left:40px !important; padding-right:40px[^@]*\.ss-box \{ width:190px/, "a computer gets the Satoslim spaces back");
  assert.ok(!report.includes("<p"), "a figure's lines are cells: with no <style> block a paragraph takes back its own 16px margins");
  assert.equal(report.match(/<td valign="top"[^>]*;border:1px solid/g)?.length, 2, "two figures side by side start and end level: the hairline is the row's cell");

  for (const [name, columns] of [["reorder", REORDER_EMAIL_COLUMNS], ["expiry", EXPIRY_EMAIL_COLUMNS]] as const) {
    assert.ok(columns.length <= 4, `the ${name} alarm has at most four columns — a fifth ran 24 px off a phone in every mail app`);
  }

  // A pasted meeting or map link: one unbroken string held the whole email wider than the screen.
  const link = "https://us06web.zoom.us/j/89123456789?pwd=abcDEFghiJKLmnoPQRstu1234567890.1&amp;from=mail";
  const wrapped = breakLongLinks(`<p title="${link}"><a href="${link}">${link}</a> satopharmaceuticals</p>`);
  assert.ok(wrapped.startsWith(`<p title="${link}"><a href="${link}">`), "an address inside a tag is never touched");
  assert.equal(wrapped.replaceAll("<wbr />", ""), `<p title="${link}"><a href="${link}">${link}</a> satopharmaceuticals</p>`, "no character is added or lost");
  const shown = wrapped.slice(wrapped.indexOf(`${link}">`, 60) + link.length + 2, wrapped.indexOf("</a>"));
  assert.ok(shown.split("<wbr />").every((piece) => piece.replace("&amp;", "&").length <= 17), "every piece fits beside a label on a phone");
  assert.ok(!/&(?:a|am|amp)?<wbr/.test(shown), "an entity is never opened");
  assert.equal(breakLongLinks(wrapped), wrapped, "a second pass changes nothing");
  const named2 = breakLongLinks("<p>https://example.com/internationalisation-and-pharmaceuticals</p>");
  assert.ok(named2.includes("internationalisation-") && named2.includes("pharmaceuticals"), "a word in an address is never cut");
  const invitation = renderSatoEmail({ bodyHtml: `<p>Join: ${link}</p>`, signOff: "", subject: "Interview" });
  assert.ok(invitation.html.includes("89123456789?<wbr />pwd="), "the letter wraps a pasted link");
  assert.ok(invitation.text.includes("https://us06web.zoom.us/j/89123456789?pwd=abcDEFghiJKLmnoPQRstu1234567890.1&from=mail"), "and the plain-text part keeps it in one piece");

  assert.ok(
    /class="phoenix-shell"[^>]*style="width:100%;max-width:680px;/.test(layout),
    "the email's frame must shrink with a small window, never hold a fixed 680px",
  );
}

/**
 * What a phone is left with when the mail app drops the <style> block: no cell may ask for more than 20 px at
 * either side, and nothing but a picture's own cap may be wider than half a phone.
 */
function fitsAPhoneWithNoRuleAtAll(name: string, markup: string) {
  let seen = 0;
  for (const [, tag, style] of markup.matchAll(/<(td|th|img)\b[^>]*?style="([^"]*)/g)) {
    for (const [, property, value] of style.matchAll(/(?:^|;)\s*(padding(?:-left|-right)?|width):([^;]*)/g)) {
      if (property === "width") {
        const px = /^(\d+)px$/.exec(value.trim());
        if (px) assert.ok(Number(px[1]) <= 160, `${name}: a ${tag} asks inline for ${value} — a phone in the Gmail app gets it`);
        continue;
      }
      const sides = [...value.matchAll(/(\d+)(?:px)?/g)].map((part) => Number(part[1]));
      const asked = property !== "padding" ? sides.slice(0, 1) : sides.length === 1 ? [sides[0]] : sides.length === 4 ? [sides[1], sides[3]] : [sides[1]];
      for (const side of asked) assert.ok(side <= 20, `${name}: a ${tag} asks inline for ${side}px at the side ("${property}:${value}") — that is a computer's space`);
      seen += 1;
    }
  }
  assert.ok(seen >= 4, `${name}: the spaces were really read (${seen})`);
}
