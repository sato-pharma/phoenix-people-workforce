// The daily Customer potential sheet, one picture per line, each in its own line's identity (owner, 16 Dec 2026).
//   node build.mjs [--out <folder>]      -> F:\Phoenix Workforce\Reports\Customer Potential Daily\<date>\
// Every figure comes from data.mjs (live production). A rep with nothing shows 0, never a blank.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { load } from "./data.mjs";

const SKILLS = "F:/Phoenix Workforce/phoenix-workforce/.claude/skills";
const AI = ["C:/Users/satoh/.claude/skills/anti-infective-identity/assets", `${SKILLS}/anti-infective-identity/assets`].find(existsSync);
const CNS = `${SKILLS}/cns-identity/assets`, PED = `${SKILLS}/pedia-identity/assets`;
const HERE = import.meta.dirname.replace(/\\/g, "/");
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const u = (p) => { if (!existsSync(p)) throw new Error(`missing artwork: ${p}`); return pathToFileURL(p).href; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const n = (v) => Number(v).toLocaleString("en-US");

// The name on the pack, where the product list spells it another way.
const PACK_NAME = { Saginko: "Saginkgo", Dopaminict: "Dopaminect" };
const GINKGO = `<svg class="gk" viewBox="0 0 220 192" fill="currentColor"><path d="M110 150L15.7 106.1A104 104 0 0 1 104.6 46.1L110 96L115.4 46.1A104 104 0 0 1 204.3 106.1Z"/><rect x="106.5" y="146" width="7" height="40"/></svg>`;
const HEX = `<svg class="gk" viewBox="0 0 240 200" fill="currentColor"><polygon points="118,38 171.7,69 171.7,131 118,162 64.3,131 64.3,69"/><polygon points="38,16 67.4,33 67.4,67 38,84 8.6,67 8.6,33"/><polygon points="204,114 233.4,131 233.4,165 204,182 174.6,165 174.6,131"/></svg>`;
const arc = (cx, c) => [150, 230, 310, 390, 470].map((r) => `<circle cx="${cx}" cy="560" r="${r}" fill="none" stroke="${c}" stroke-width="1"/>`).join("");

const DRESS = {
  anti_infective: {
    file: "Anti-Infective", label: "Anti-Infective", stops: "#0b3685 0%,#052462 36%,#001641 70%,#000a26 100%", base: "#000a26", zebra: "rgba(0,10,38,.06)",
    l: "#d20000", r: "#0384db", lHi: "#ff5c5c", rHi: "#63bcf4", strong: "#0253a6", eyebrow: "#67c2f6", mark: `<em></em>`,
    texture: `<svg class="tex" style="opacity:.16" viewBox="0 0 1200 560" preserveAspectRatio="none">${arc(0, "#ff5c5c")}${arc(1200, "#63bcf4")}</svg>`,
    order: ["Royafloxacin", "Saginko"], packs: [[`${AI}/royafloxacin-500-carton.png`, 150], [`${AI}/saginkgo-120-carton.png`, 146]],
  },
  cns: {
    file: "CNS", label: "CNS", stops: "#2f6b33 0%,#1d5226 36%,#0f3a1a 70%,#04210f 100%", base: "#04210f", zebra: "rgba(4,33,15,.06)",
    l: "#63b24a", r: "#e5732a", lHi: "#8fd36f", rHi: "#ffa061", strong: "#3d7f2d", eyebrow: "#a7e08f", mark: GINKGO,
    texture: `<img class="tex" style="opacity:.26" src="${u(`${CNS}/connectome-ranking.svg`)}">`,
    order: ["Tebofortin", "Conviban", "Rispadex", "Dopaminict", "Dolabactin"], packs: [[`${HERE}/packs/intens.png`, 134], [`${HERE}/packs/forte.png`, 128]],
  },
  pedia: {
    file: "Pedia", label: "Pedia", stops: "#1c7f6c 0%,#136356 36%,#0a4645 70%,#032427 100%", base: "#032427", zebra: "rgba(3,36,39,.06)",
    l: "#c17e11", r: "#3eab95", lHi: "#f0b94a", rHi: "#7fd9c6", strong: "#2a7a69", eyebrow: "#a9e3d6", mark: HEX,
    texture: `<img class="tex" style="opacity:.5" src="${u(`${PED}/hexfield-ranking.svg`)}">`,
    order: ["Lacto Advanced", "Ivyronc", "Guamusin"], packs: [[`${PED}/lacto-advanced-pair-cans.png`, 141], [`${PED}/ivyronc-syrup-pack.png`, 165], [`${PED}/guamusin-sachet-pack.png`, 118]],
  },
};

// One row per working rep; a rep on two territories is one row, two people on one territory are one row together.
export function rowsOf(line, families) {
  const byPeople = new Map();
  for (const s of line.seats) {
    if (!s.people.length) continue;
    const k = s.people.map((p) => p.hr).sort().join("+");
    const row = byPeople.get(k) ?? { dm: s.dm, name: s.people.map((p) => tidy(p.nick || p.full || "Unnamed employee")).join(" and "), areas: [], region: s.region ?? "", customers: 0, filled: 0, linked: 0, links: 0, waiting: 0, bySystem: 0, byHand: 0, added: { links: 0, waiting: 0, linked: 0, filled: 0, entries: 0, rx: {} }, rx: Object.fromEntries(families.map((f) => [f, 0])) };
    row.areas.push(tidyArea(s.area)); row.customers += s.customers; row.filled += s.filled; row.linked += s.linked;
    for (const k2 of ["links", "waiting", "bySystem", "byHand"]) row[k2] += s[k2];
    for (const [f, v] of Object.entries(s.rx)) row.rx[f] = (row.rx[f] ?? 0) + v;
    for (const k2 of ["links", "waiting", "linked", "filled", "entries"]) row.added[k2] += s.added[k2];
    for (const [f, v] of Object.entries(s.added.rx)) row.added.rx[f] = (row.added.rx[f] ?? 0) + v;
    byPeople.set(k, row);
  }
  const rows = [...byPeople.values()].map((r) => ({ ...r, total: Object.values(r.rx).reduce((a, b) => a + b, 0), added: { ...r.added, total: Object.values(r.added.rx).reduce((a, b) => a + b, 0), any: r.added.links + r.added.waiting + r.added.entries > 0 } }));
  return rows.sort((a, b) => b.total - a.total || b.filled - a.filled || b.linked - a.linked || a.region.localeCompare(b.region) || a.name.localeCompare(b.name));
}
const tidyArea = (a) => String(a ?? "").replace(/\s+-\s*|\s*-\s+/g, " - ").replace(/([a-z])(\d)/g, "$1 $2").replace(/Port said/, "Port Said").trim();
const tidy = (name) => name.replace(/(^|\s)([a-z])/g, (_, e, c) => e + c.toUpperCase());

// "14 more pharmacies linked", or that nothing was added: every rep's line says one or the other, or his own + figures do.
const WORD = process.argv.includes("--today") ? "today" : "yesterday";
const pharmacies = (v) => `${n(v)} ${v === 1 ? "pharmacy" : "pharmacies"}`;
function addedText(a) {
  if (!a.any) return `<span class="no">Nothing added ${WORD}</span>`;
  const said = [a.links ? `+${pharmacies(a.links)} linked` : "", a.waiting ? `${a.links ? `${n(a.waiting)}` : pharmacies(a.waiting)} waiting` : ""].filter(Boolean).join(", ");
  return said ? `<span class="up">${said}</span>` : "";
}

// How a rep's pharmacies were added: chosen from the system's list, or by hand.
// The DM by his own short name; a vacant seat says so, an acting DM says acting.
const dmName = (dm) => (dm.people.length ? esc(dm.people.map((p) => tidy(p.nick || String(p.full ?? "").split(/\s+/).slice(0, 2).join(" "))).join(" and ")) + (dm.acting ? " <em>(acting)</em>" : "") : "<em>No DM yet</em>");
const sourceText = (r) => (r.bySystem + r.byHand ? `<span class="src">Pharmacies: ${n(r.bySystem)} system, ${r.byHand ? `<b>${n(r.byHand)} by hand</b>` : "0 by hand"}</span>` : "");

function page(line, now, yesterday) {
  const d = DRESS[line.code];
  const families = [...d.order.filter((f) => line.products.includes(f)), ...line.products.filter((f) => !d.order.includes(f))];
  const rows = rowsOf(line, families);
  for (const r of rows) for (const f of Object.keys(r.rx)) if (!families.includes(f)) families.push(f);
  // Grouped under their DM (owner, 17 Dec 2026): the DM row carries the team subtotal; teams ordered by total Rx, reps inside as before.
  const teams = new Map();
  for (const r of rows) { const t = teams.get(r.dm.seat) ?? { dm: r.dm, rows: [] }; t.rows.push(r); teams.set(r.dm.seat, t); }
  const groups = [...teams.values()].map((t) => { const g = (pick) => t.rows.reduce((s, r) => s + pick(r), 0); return { ...t, S: { customers: g((r) => r.customers), linked: g((r) => r.linked), filled: g((r) => r.filled), total: g((r) => r.total), rx: Object.fromEntries(families.map((f) => [f, g((r) => r.rx[f] ?? 0)])) }, P: { linked: g((r) => r.added.linked), filled: g((r) => r.added.filled), total: g((r) => r.added.total), rx: Object.fromEntries(families.map((f) => [f, g((r) => r.added.rx[f] ?? 0)])) } }; })
    .sort((a, b2) => b2.S.total - a.S.total || b2.S.filled - a.S.filled || b2.S.linked - a.S.linked || a.dm.region.localeCompare(b2.dm.region));
  const sum = (pick) => rows.reduce((t, r) => t + pick(r), 0);
  const T = { customers: sum((r) => r.customers), filled: sum((r) => r.filled), linked: sum((r) => r.linked), links: sum((r) => r.links), waiting: sum((r) => r.waiting), bySystem: sum((r) => r.bySystem), byHand: sum((r) => r.byHand), total: sum((r) => r.total), rx: Object.fromEntries(families.map((f) => [f, sum((r) => r.rx[f] ?? 0)])) };
  const A = { links: sum((r) => r.added.links), waiting: sum((r) => r.added.waiting), linked: sum((r) => r.added.linked), filled: sum((r) => r.added.filled), total: sum((r) => r.added.total), moved: rows.filter((r) => r.added.any).length, rx: Object.fromEntries(families.map((f) => [f, sum((r) => r.added.rx[f] ?? 0)])) };
  const nm = (f) => esc(PACK_NAME[f] ?? f);
  const wide = families.length > 3;
  const heads = [["Customers", T.customers], ["With pharmacies", T.linked, 0, A.linked], ["Potential filled", T.filled, 0, A.filled]];
  const prod = families.map((f) => [nm(f), T.rx[f], 0, A.rx[f]]), tot = ["Total Rx", T.total, 1, A.total];
  const bands = wide ? [[...heads, tot], prod] : [[...heads, ...prod, tot]];
  const fieldH = wide ? 656 : 512, rowH = 94, splitH = 90, sayH = 60, headH = 84, totH = 80, dmH = 74, footH = 214, baseH = 50;
  const H = fieldH + 8 + splitH + sayH + headH + totH + rows.length * rowH + groups.length * dmH + footH + baseH;
  const first = wide ? 24.2 : 33, num = (100 - first) / (families.length + 4);
  // Five products leave no air at equal widths: the long product names and the total get a little more, the short counts a little less.
  const widths = wide ? [7.6, 8.6, 7.6, 8.8, 8.2, 8.0, 9.0, 8.4, 9.6] : Array(families.length + 4).fill(num);
  if (widths.length !== families.length + 4) throw new Error(`${line.code}: ${families.length} products need their own column widths`);
  const fmt = (o) => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", ...o }).format(now);
  const plus = (a) => (a ? `<i>+${n(a)}</i>` : "");
  const c = (v, cls = "", a = 0) => `<td class="${v ? cls : "z"}">${n(v)}${plus(a)}</td>`;
  const on = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(`${yesterday}T00:00:00Z`)).replace(",", "");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="stylesheet" href="${u(`${CNS}/fonts/fonts.css`)}"><style>
*{margin:0;padding:0;box-sizing:border-box}body{width:1200px;height:${H}px;overflow:hidden;background:#fff;font-family:Inter,sans-serif;-webkit-font-smoothing:antialiased;position:relative;color:#0a1322}
.field{position:absolute;left:0;right:0;top:0;height:${fieldH}px;overflow:hidden;background:radial-gradient(1300px 640px at 50% 26%,${d.stops})}
.tex{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.grain{position:absolute;inset:0;width:100%;height:100%;opacity:.055;mix-blend-mode:overlay}
.vig{position:absolute;inset:0;background:radial-gradient(1000px 560px at 50% 46%,rgba(0,0,0,0) 40%,rgba(0,0,0,.36) 100%)}
.fr1{position:absolute;inset:22px;border:1px solid rgba(255,255,255,.15)}.fr2{position:absolute;inset:28px;border:1px solid rgba(255,255,255,.055)}
.logo{position:absolute;left:56px;top:54px;height:56px}
.seal{position:absolute;right:56px;top:50px;width:108px;height:108px;border:1px solid rgba(255,255,255,.3);background:rgba(0,0,0,.26);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;box-shadow:inset 0 0 0 5px rgba(255,255,255,.045)}
.seal b{font:500 42px/1 'Playfair Display',serif;color:#fff;font-variant-numeric:lining-nums}.seal i{width:34px;height:2px;background:linear-gradient(90deg,${d.l} 50%,${d.r} 50%)}.seal span{font-size:11px;font-weight:700;letter-spacing:.2em;margin-right:-.2em;color:rgba(255,255,255,.78)}
.head{position:absolute;left:0;right:0;top:62px;text-align:center}.eyebrow{color:${d.eyebrow};font-size:15px;font-weight:700;letter-spacing:.34em;text-indent:.34em;text-transform:uppercase}
.evt{margin-top:60px;font:500 78px/1.04 'Playfair Display',serif;letter-spacing:.025em;color:#fff;text-shadow:0 2px 14px rgba(0,0,0,.34)}
.rs{margin:18px auto 0;width:320px;display:flex;align-items:center}.rs s{flex:1;height:2px}.rs s:first-child{background:linear-gradient(90deg,transparent,${d.l})}.rs s:last-child{background:linear-gradient(90deg,${d.r},transparent)}
.rs em{width:8px;height:8px;background:#fff;transform:rotate(45deg);margin:0 12px}.rs .gk{width:36px;height:31px;margin:0 12px;color:#fff}
.figs{position:absolute;left:56px;right:56px;bottom:56px;display:flex;flex-direction:column;gap:30px}.figs dl{display:flex}
.figs dl div{flex:1;text-align:center;border-left:1px solid rgba(255,255,255,.18)}.figs dl div:first-child{border-left:0}
.figs dt{font-size:13.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:rgba(255,255,255,.8);white-space:nowrap}
.figs dd{margin-top:12px;font:500 54px/1 'Playfair Display',serif;font-variant-numeric:lining-nums;color:#fff}.figs .t dd{color:${d.rHi}}.figs dd+dd{margin-top:9px;font:600 15px/1 Inter,sans-serif;color:${d.eyebrow};white-space:nowrap}.figs .t dd+dd{color:${d.eyebrow}}
.seam{position:absolute;left:0;right:0;top:${fieldH}px;height:8px;background:linear-gradient(90deg,${d.l} 50%,${d.r} 50%)}
.split{position:absolute;left:56px;right:58px;top:${fieldH + 8}px;height:${splitH}px;padding-top:26px}.split p{display:flex;align-items:baseline;justify-content:space-between;font-size:17px;font-weight:600}.split p b{font-weight:700;font-size:21px;font-variant-numeric:tabular-nums lining-nums}.split p u{text-decoration:none;display:inline-block;width:13px;height:13px;margin:0 9px 0 26px}
.split div{display:flex;gap:3px;height:12px;margin-top:14px}.split div s{display:block;height:12px;min-width:3px}
.say{position:absolute;left:56px;right:58px;top:${fieldH + 8 + splitH}px;height:${sayH}px;display:flex;align-items:flex-end;justify-content:space-between;font-size:17px;font-weight:600;color:#0a1322}.say b{color:${d.strong};font-weight:700}
table{position:absolute;left:44px;top:${fieldH + 8 + splitH + sayH}px;width:1112px;table-layout:fixed;border-collapse:collapse}
th{height:${headH}px;vertical-align:bottom;padding:0 ${wide ? 4 : 8}px 14px;font-size:${wide ? 13 : 14.5}px;font-weight:700;line-height:1.25;letter-spacing:.03em;color:#4c5963;text-align:right;border-bottom:2px solid ${d.base}}
td{height:${rowH}px;padding:0 ${wide ? 4 : 8}px;font-size:23px;font-weight:700;text-align:right;font-variant-numeric:tabular-nums lining-nums;border-bottom:1px solid #e4e9ee}
th:first-child,td:first-child{text-align:left;padding-left:12px}th:last-child,td:last-child{padding-right:14px}
tr.zb td{background:${d.zebra}}
tr.dm td{height:${dmH}px;font-size:22px;font-weight:700;color:${d.base};border-top:2px solid ${d.base};border-bottom:1px solid ${d.base}}tr.dm td i{color:${d.strong}}tr.dm .lb{display:block;white-space:nowrap;font-size:12px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:#63707a}tr.dm .dn{display:block;margin-top:3px;font-size:19px;font-weight:700;line-height:1.15;color:${d.strong}}tr.dm .dn em{font-style:normal;font-weight:500;color:#63707a}td.c{font-weight:500}td.z{font-weight:500;color:#7b8791}td.t{color:${d.strong}}
td .nm{display:block;font-size:20px;font-weight:600;line-height:1.15;letter-spacing:-.005em}td i{display:block;margin-top:1px;font:700 14.5px/1.2 Inter,sans-serif;color:${d.strong}}td .up,td .no{display:block;font-size:13.5px;line-height:1.25;font-weight:700;color:${d.strong}}td .no{font-weight:500;color:#7b8791}td .src{display:block;font-size:13.5px;font-weight:500;line-height:1.25;color:#63707a;letter-spacing:0;text-transform:none;white-space:nowrap}td .src b{font-weight:700;color:#0a1322}td .ar{display:block;font-size:13.5px;font-weight:500;line-height:1.25;color:#63707a}
tr.sum td{height:${totH}px;font-size:25px;font-weight:700;color:#0a1322;border-bottom:2px solid ${d.base}}tr.sum td:first-child{font-size:17px;letter-spacing:.1em;text-transform:uppercase}
.foot{position:absolute;left:0;right:0;bottom:${baseH}px;height:${footH}px;overflow:hidden}.wm{position:absolute;right:6px;top:18px;width:280px;opacity:.1}
.note{position:absolute;left:56px;top:34px;width:510px}.note b{display:block;font-size:12.5px;letter-spacing:.2em;text-transform:uppercase;color:#63707a}.note p{margin-top:9px;font-size:18px;line-height:1.42;font-weight:500}
.packs{position:absolute;right:76px;bottom:20px;display:flex;align-items:flex-end;gap:30px}.packs img{display:block}
.base{position:absolute;left:0;right:0;bottom:0;height:${baseH}px;background:${d.base};display:flex;align-items:center;justify-content:space-between;padding:0 56px;color:rgba(255,255,255,.74);font-size:12.5px;font-weight:600;letter-spacing:.2em;text-transform:uppercase}
</style></head><body>
<div class="field">${d.texture}<svg class="grain"><filter id="g"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="4"/></filter><rect width="100%" height="100%" filter="url(#g)"/></svg><div class="vig"></div><div class="fr1"></div><div class="fr2"></div>
<img class="logo" src="${u(`${CNS}/sato-pharma-reverse.png`)}"><div class="seal"><b>${fmt({ day: "2-digit" })}</b><i></i><span>${fmt({ month: "short" }).slice(0, 3).toUpperCase()} ${fmt({ year: "2-digit" })}</span></div>
<div class="head"><div class="eyebrow">${d.label} line</div><div class="evt">Customer Potential</div><div class="rs"><s></s>${d.mark}<s></s></div></div>
<div class="figs">${bands.map((b) => `<dl>${b.map(([k, v, t, a]) => `<div${t ? ' class="t"' : ""}><dt>${k}</dt><dd>${n(v)}</dd>${a === undefined ? "" : `<dd>${a ? "+" : ""}${n(a)} ${WORD}</dd>`}</div>`).join("")}</dl>`).join("")}</div></div><div class="seam"></div>
<div class="split"><p><span>${pharmacies(T.bySystem + T.byHand)} added so far${T.waiting ? `, ${n(T.waiting)} waiting for a Sato code` : ""}</span><span><u style="background:${d.base}"></u><b>${n(T.bySystem)}</b> from the system<u style="background:${d.r}"></u><b>${n(T.byHand)}</b> by hand</span></p><div>${T.bySystem ? `<s style="flex:${T.bySystem};background:${d.base}"></s>` : ""}${T.byHand ? `<s style="flex:${T.byHand};background:${d.r}"></s>` : ""}</div></div>
<div class="say"><span><b>+</b>&nbsp; added ${WORD === "today" ? "today so far" : "yesterday"}, ${on}</span><span>${n(A.moved)} of ${n(rows.length)} reps added something, ${pharmacies(A.links)} linked</span></div>
<table><colgroup><col style="width:${first}%">${widths.map((w) => `<col style="width:${w}%">`).join("")}</colgroup><thead><tr><th>Medical representative</th><th>Customers</th><th>With pharmacies</th><th>Potential filled</th>${families.map((f) => `<th>${nm(f)}</th>`).join("")}<th>Total Rx</th></tr></thead>
<tbody>${groups.map((g) => `<tr class="dm"><td><span class="lb">DM · ${esc(g.dm.region)} · ${n(g.rows.length)} ${g.rows.length === 1 ? "rep" : "reps"}</span><span class="dn">${dmName(g.dm)}</span></td>${c(g.S.customers, "c")}${c(g.S.linked, "", g.P.linked)}${c(g.S.filled, "", g.P.filled)}${families.map((f) => c(g.S.rx[f] ?? 0, "", g.P.rx[f])).join("")}${c(g.S.total, "t", g.P.total)}</tr>` + g.rows.map((r, i) => `<tr class="r${i % 2 ? " zb" : ""}"><td><span class="nm">${esc(r.name)}</span><span class="ar">${esc(r.areas.join(" and "))}</span>${sourceText(r)}${addedText(r.added)}</td>${c(r.customers, "c")}${c(r.linked, "", r.added.linked)}${c(r.filled, "", r.added.filled)}${families.map((f) => c(r.rx[f] ?? 0, "", r.added.rx[f])).join("")}${c(r.total, "t", r.added.total)}</tr>`).join("")).join("")}
<tr class="sum"><td>Line total</td><td>${n(T.customers)}</td><td>${n(T.linked)}${plus(A.linked)}</td><td>${n(T.filled)}${plus(A.filled)}</td>${families.map((f) => `<td>${n(T.rx[f])}${plus(A.rx[f])}</td>`).join("")}<td>${n(T.total)}${plus(A.total)}</td></tr></tbody></table>
<div class="foot"><img class="wm" src="${u(`${CNS}/sato-arabic-navy.png`)}"><div class="note"><b>${fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" })}, ${fmt({ hour: "numeric", minute: "2-digit", hour12: true }).toUpperCase()}</b><p>Validated PM customers. With pharmacies: at least one pharmacy linked.${T.waiting ? " Waiting: no Sato code yet, so not linked." : ""} By hand: added by the rep, not chosen from the system's list. Rx: prescriptions a month.</p></div>
<div class="packs">${d.packs.map(([p, h]) => `<img src="${u(p)}" style="height:${h}px">`).join("")}</div></div>
<div class="base"><span>Sato Pharma &nbsp;·&nbsp; ${d.label}</span><span>www.satopharma.com</span></div></body></html>`;
  return { html, H, T, A, rows, families, file: d.file };
}

const now = new Date();
const { today, yesterday, lines } = await load();
const at = process.argv.indexOf("--out");
const out = at > 0 ? process.argv[at + 1] : `F:/Phoenix Workforce/Reports/Customer Potential Daily/${today}`;
mkdirSync(out, { recursive: true });
const totals = { readAt: now.toISOString() };
const work = mkdtempSync(join(tmpdir(), "potential-"));
for (const code of Object.keys(DRESS)) {
  const line = lines[code];
  if (!line) { console.log(`${code}: line not open, skipped`); continue; }
  const s = page(line, now, yesterday);
  // The rows must add up to the raw seats, or nothing is drawn.
  const raw = line.seats.filter((x) => x.people.length);
  const rawRx = raw.reduce((t, x) => t + Object.values(x.rx).reduce((a, b) => a + b, 0), 0);
  if (rawRx !== s.T.total || raw.reduce((t, x) => t + x.customers, 0) !== s.T.customers) throw new Error(`${code}: totals do not reconcile`);
  if (s.A.linked > s.T.linked || s.A.filled > s.T.filled || Object.values(s.A.rx).reduce((a, b) => a + b, 0) !== s.A.total || s.A.total > s.T.total) throw new Error(`${code}: yesterday does not reconcile`);
  // Every pharmacy is from the system or by hand, and linked or waiting: the two ways of counting them are one number.
  if (s.T.bySystem + s.T.byHand !== s.T.links + s.T.waiting || s.T.byHand !== raw.reduce((t, x) => t + x.byHand, 0)) throw new Error(`${code}: the pharmacies do not reconcile`);
  const html = join(work, `${code}.html`), shot = join(work, `${code}.png`), png = join(out, `${s.file} - Customer Potential - ${today}.png`);
  writeFileSync(html, s.html);
  const run = spawnSync(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars", `--user-data-dir=${join(work, "chrome")}`, "--force-device-scale-factor=2", `--window-size=1200,${s.H}`, "--virtual-time-budget=9000", `--screenshot=${shot}`, pathToFileURL(html).href], { timeout: 90000 });
  if (!existsSync(shot)) throw new Error(`${code}: no picture written. ${run.stderr}`);
  const b = readFileSync(shot); // PNG header: width at 16, height at 20
  if (b.readUInt32BE(16) !== 2400 || b.readUInt32BE(20) !== s.H * 2) throw new Error(`${code}: wrong size`);
  copyFileSync(shot, png); // only a picture made by THIS run ever reaches the folder
  totals[s.file] = { reps: s.rows.length, ...s.T, yesterday: { day: yesterday, ...s.A }, rows: s.rows.map(({ name, customers, linked, filled, links, waiting, bySystem, byHand, total, rx, added }) => ({ name, customers, linked, filled, links, waiting, bySystem, byHand, total, rx, added })) };
  const vacant = line.seats.filter((x) => !x.people.length);
  console.log(`${s.file}: ${s.rows.length} reps, ${s.T.customers} customers, ${s.T.linked} with pharmacies, ${s.T.filled} filled, pharmacies ${s.T.bySystem} from the system and ${s.T.byHand} by hand (${s.T.links} linked, ${s.T.waiting} waiting), ${s.families.map((f) => `${f} ${s.T.rx[f]}`).join(", ")}, total Rx ${s.T.total}; added ${yesterday}: ${s.A.moved} of ${s.rows.length} reps, ${s.A.links} pharmacies linked (${s.A.waiting} waiting), ${s.A.linked} customers given pharmacies, ${s.A.filled} filled, Rx ${s.A.total}; left out: ${vacant.length} vacant territories (${vacant.reduce((t, x) => t + x.customers, 0)} customers, ${vacant.reduce((t, x) => t + Object.values(x.rx).reduce((a, b2) => a + b2, 0), 0)} Rx)\n  ${png}`);
}
writeFileSync(join(out, "totals.json"), JSON.stringify(totals, null, 1));
