// The Customer Potential ACCURACY pictures, one per line, in the daily tracking picture's own dress (owner, 24 Dec 2026).
//   1) the figures: read-job.sh on the spare laptop (Potential vs sales' own engine)  2) node build.mjs <figures.json> [--out <folder>]
// HIS RULE: a potential is ACCURATE when the doctor's sales are equal to or bigger than what the rep said; only less is
// inaccurate. One doctor and one product = one potential. Sales = average boxes a month the doctor's linked pharmacies
// bought, July to the last published closing; a shared pharmacy is split by prescriptions (his "Keep the split", 22 Dec).
// "Sold vs said" = the 22 Dec ranking's accuracy: per doctor the mean of min(1, sold / said), then the rep's mean.
// CNS is drawn WITH the Office share only (his word, 24 Dec 2026: "use the CNS one with the Office share"). Nothing here adds boxes across products.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { CHROME, CNS, DRESS, RED, css, esc, footStrip, n, sharp, tidy, tidyArea, u } from "./shell.mjs";
import { load } from "../potential-daily/data.mjs";

const data = JSON.parse(readFileSync(process.argv[2], "utf8"));
const PRODUCTS = {
  anti_infective: [["Royafloxacin"], ["Saginko", "Saginkgo"]],
  cns: [["Tebofortin"], ["Conviban"], ["Rispadex"], ["Dolabactin"], ["Dopaminict", "Dopaminect"]],
  pedia: [["Lacto Advanced"], ["Ivyronc"], ["Guamusin"]],
};
const mean = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0);
const monthName = (p) => new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(new Date(`${p}-01T00:00:00Z`));

const blank = (fams) => ({ doctors: 0, judged: 0, accurate: 0, entries: 0, shares: [], by: Object.fromEntries(fams.map((f) => [f, { entries: 0, accurate: 0, said: 0, sold: 0 }])) });
function addTo(into, from) {
  for (const k of ["doctors", "judged", "accurate", "entries"]) into[k] += from[k];
  into.shares.push(...from.shares);
  for (const [f, v] of Object.entries(from.by)) for (const k of Object.keys(v)) into.by[f][k] += v[k];
  return into;
}

function rowsOf(line, liveLine, key) {
  const fams = PRODUCTS[line].map(([f]) => f);
  const seatFigures = new Map(data.territories.filter((t) => t.line === line).map((t) => [t.seatId, { ...blank(fams), doctors: t.customers }]));
  for (const c of data.customers) {
    const s = seatFigures.get(c.seatId);
    if (!s || !c.codes || !c.closed.length) continue; // no pharmacy with a code: nothing can be judged
    s.judged += 1;
    s.shares.push(mean(c[key].map((p) => {
      const sold = Math.max(0, mean(c.closed.map((m) => p.months[m] ?? 0)));
      const v = s.by[p.family];
      if (!v) throw new Error(`unknown product ${p.family}`);
      const ok = sold >= p.rx;
      v.entries += 1; v.said += p.rx; v.sold += sold; s.entries += 1;
      if (ok) { v.accurate += 1; s.accurate += 1; }
      return Math.min(1, sold / p.rx);
    })));
  }
  // One row per working rep, named as the tracking picture names them; a rep on two territories is one row.
  const byPeople = new Map();
  for (const s of liveLine.seats) {
    if (!s.people.length) continue;
    const f = seatFigures.get(s.seat);
    if (!f) throw new Error(`no figures for ${s.seat}`);
    const k = s.people.map((p) => p.hr).sort().join("+");
    const row = byPeople.get(k) ?? { ...blank(fams), dm: s.dm, name: s.people.map((p) => tidy(p.nick || p.full || "Unnamed employee")).join(" and "), areas: [] };
    row.areas.push(tidyArea(s.area));
    byPeople.set(k, addTo(row, f));
  }
  return [...byPeople.values()];
}
const shareOf = (r) => (r.judged ? mean(r.shares) * 100 : null);
const rate = (r) => (r.entries ? r.accurate / r.entries : -1);
const order = (a, b) => rate(b) - rate(a) || (shareOf(b) ?? -1) - (shareOf(a) ?? -1) || a.name.localeCompare(b.name);
// Never rounded up to a cleaner figure: 0 only when nothing was sold, 100% only when it is.
const pct = (v) => (v > 0 && v < 0.1 ? "0.1" : v < 100 && v > 99.9 ? "99.9" : v.toFixed(1));
const box = (v) => (v > 0 && v < 0.5 ? "&lt;1" : n(Math.round(v)));

function page(line, liveLine, key, now) {
  const d = DRESS[line], products = PRODUCTS[line].map(([f, label]) => ({ f, label: label ?? f })), many = products.length > 3, two = products.length > 2; // two: said and sold on their own lines
  const fams = products.map((p) => p.f);
  const rows = rowsOf(line, liveLine, key).sort(order);
  const T = rows.reduce(addTo, blank(fams));
  const teams = new Map();
  for (const r of rows) { const t = teams.get(r.dm.seat) ?? { dm: r.dm, rows: [], S: blank(fams) }; t.rows.push(r); addTo(t.S, r); teams.set(r.dm.seat, t); }
  const groups = [...teams.values()].sort((a, b) => order({ ...a.S, name: a.dm.region }, { ...b.S, name: b.dm.region }));
  const none = rows.filter((r) => r.entries > 0 && r.accurate === 0), idle = rows.filter((r) => r.entries === 0);
  const closed = data.published.filter((p) => p.startsWith(`${line}|`)).map((p) => p.split("|")[1]).sort();
  const span = `${monthName(closed[0])} to ${monthName(closed.at(-1))}`;
  const office = line !== "cns" ? "" : key === "office" ? "Office share counted" : "Without the Office share";
  const fmt = (o) => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", ...o }).format(now);
  const seg = (v, c) => (v ? `<s style="flex:${v};background:${c}"></s>` : "");
  const product = (v) => (!v.entries ? `<td class="p"><span class="z">&ndash;</span></td>`
    : `<td class="p"><b class="${v.accurate ? "good" : "nil"}">${n(v.accurate)}</b><small> of ${n(v.entries)}</small><i>said <strong>${n(v.said)}</strong>${two ? "<br>" : " · "}sold <strong>${box(v.sold)}</strong></i></td>`);
  const cells = (x) => {
    const s = shareOf(x);
    return `<td class="doc"><b>${n(x.doctors)}</b><i>${x.judged === x.doctors ? "all judged" : `${n(x.judged)} judged`}</i></td>`
      + (x.entries ? `<td class="acc"><b class="${x.accurate ? "good" : "nil"}">${n(x.accurate)}</b><small> of ${n(x.entries)}</small><i>${n(x.entries - x.accurate)} inaccurate</i></td>` : `<td class="acc"><span class="z">&ndash;</span></td>`)
      + products.map((p) => product(x.by[p.f])).join("")
      + (s === null ? `<td class="sh"><span class="z">&ndash;</span></td>` : `<td class="sh"><b>${pct(s)}%</b><div class="bar">${seg(s, d.done)}${seg(100 - s, "#dfe5ea")}</div></td>`);
  };
  const dmName = (dm) => (dm.people.length ? esc(dm.people.map((p) => tidy(p.nick || String(p.full ?? "").split(/\s+/).slice(0, 2).join(" "))).join(" and ")) + (dm.acting ? " <em>(acting)</em>" : "") : "<em>No DM yet</em>");
  const W = many ? [21.5, 9, 12, ...products.map(() => 9.8), 8.5] : products.length === 3 ? [27.5, 10.5, 14, 12, 12, 12, 12] : [29, 10.5, 13, 17.5, 17.5, 12.5];
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="stylesheet" href="${u(`${CNS}/fonts/fonts.css`)}"><style>${css(d)}
.pct>b{font-size:118px}.pct>b span{font-size:58px}.rem b{color:${RED}}
.prods{display:grid;grid-template-columns:repeat(${products.length},1fr);margin-top:30px}.prods div{padding:0 0 0 ${many ? 16 : 22}px;border-left:1px solid #dfe5ea}.prods div:first-child{padding-left:0;border-left:0}
.prods dt{font-size:${many ? 16 : 18}px;font-weight:700;color:#0a1322;white-space:nowrap}.prods dd{margin-top:9px;font-size:${many ? 32 : 38}px;font-weight:700;line-height:1;white-space:nowrap}.prods dd small{font-size:${many ? 15 : 18}px;font-weight:500;color:#63707a}
.prods p{margin-top:9px;font-size:${many ? 14.5 : 16}px;line-height:1.45;font-weight:500;color:#63707a;white-space:nowrap}.prods p strong{font-weight:700;color:#2c3740}
.leg{display:flex;gap:34px;margin-top:16px;font-size:16px;font-weight:600;color:#2c3740}.leg span{display:flex;align-items:center;gap:10px;white-space:nowrap}.leg u{display:block;width:14px;height:14px}
th{padding:0 ${many ? 7 : 11}px 13px;font-size:${many ? 12 : 13.5}px;letter-spacing:${many ? ".03em" : ".06em"}}th:nth-child(2),td:nth-child(2){text-align:right}
td{height:${two ? 106 : 96}px;padding:0 ${many ? 7 : 11}px}td i{font-weight:500;color:#63707a;font-size:${many ? 14 : 15}px;line-height:1.35}td i strong{font-weight:700;color:#2c3740}
td>b{font-size:${many ? 25 : 28}px}td small{font-size:${many ? 15 : 17}px;white-space:nowrap}td.p,td.acc,td.doc,td.sh{white-space:nowrap}
.nm{font-size:${many ? 21 : 23}px}.ar{font-size:15px}tr.dm .nm{font-size:${many ? 20 : 22}px}tr.dm .lb{letter-spacing:${many ? ".08em" : ".16em"}}tr.dm td{height:${two ? 106 : 94}px}
.good{color:${d.done}}.nil{color:#8d99a3}td.sh .bar{flex:none;height:8px;margin-top:7px;gap:0}td.sh>b{font-size:${many ? 21 : 24}px}td.sh .bar s{min-width:0}
.foot{height:${d.packs.length > 2 ? 372 : 330}px}.note{width:${d.packs.length > 2 ? 600 : 640}px}.note p{font-size:16px}
</style></head><body>
<div class="field">${d.texture}<svg class="grain"><filter id="g"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="4"/></filter><rect width="100%" height="100%" filter="url(#g)"/></svg><div class="vig"></div><div class="fr1"></div><div class="fr2"></div>
<img class="logo" src="${u(`${CNS}/sato-pharma-reverse.png`)}"><div class="seal"><b>${fmt({ day: "2-digit" })}</b><i></i><span>${fmt({ month: "short" }).slice(0, 3).toUpperCase()} ${fmt({ year: "2-digit" })}</span></div>
<div class="head"><div class="eyebrow">${d.label} line</div><div class="evt">Potential Accuracy</div><div class="rs"><s></s>${d.mark}<s></s></div></div></div><div class="seam"></div>
<section class="sum"><div class="top"><div class="pct"><b>${pct((T.accurate / T.entries) * 100)}<span>%</span></b><div class="lead"><p class="k">Accurate</p><p class="v"><b>${n(T.accurate)}</b> of <b>${n(T.entries)}</b> potentials sold as said, or more</p><p class="y">Sales: ${span} closing${office ? ` · ${office}` : ""}</p></div></div>
<div class="rem"><p class="k">Inaccurate</p><b>${n(T.entries - T.accurate)}</b><p>sold less than the rep said</p></div></div>
<div class="big">${seg(T.accurate, d.done)}${seg(T.entries - T.accurate, RED)}</div><div class="leg"><span><u style="background:${d.done}"></u>Accurate</span><span><u style="background:${RED}"></u>Inaccurate</span></div>
<dl class="prods">${products.map((p) => { const v = T.by[p.f]; return `<div><dt>${p.label}</dt><dd><span class="${v.accurate ? "good" : "nil"}">${n(v.accurate)}</span><small> of ${n(v.entries)} accurate</small></dd><p>said <strong>${n(v.said)}</strong> a month${many ? "<br>" : " · "}sold <strong>${box(v.sold)}</strong> a month</p></div>`; }).join("")}</dl></section>
<div class="open"><span><u></u>Red: not one accurate potential</span><b>${n(none.length)} of ${n(rows.length)} reps</b></div>
<table><colgroup>${W.map((w) => `<col style="width:${w}%">`).join("")}</colgroup>
<thead><tr><th>Medical representative</th><th>Validated<br>doctors</th><th>Accurate</th>${products.map((p) => `<th>${p.label.replace(" ", "<br>")}</th>`).join("")}<th>Sold<br>vs said</th></tr></thead>
<tbody>${groups.map((g) => `<tr class="dm"><td><span class="lb">DM · ${esc(g.dm.region)} · ${n(g.rows.length)} ${g.rows.length === 1 ? "rep" : "reps"}</span><span class="nm">${dmName(g.dm)}</span></td>${cells(g.S)}</tr>` + g.rows.map((r) => `<tr${none.includes(r) ? ` class="no"` : ""}><td><span class="nm">${esc(r.name)}</span><span class="ar">${esc(r.areas.join(" and "))}</span>${idle.includes(r) ? `<span class="ar">No potential entered yet</span>` : ""}</td>${cells(r)}</tr>`).join("")).join("")}</tbody></table>
<div class="foot"><img class="wm" src="${u(`${CNS}/sato-arabic-navy.png`)}"><div class="note"><b>${fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" })}, ${fmt({ hour: "numeric", minute: "2-digit", hour12: true }).toUpperCase()}</b><p>A potential is one doctor and one product. <strong>Accurate:</strong> the doctor's linked pharmacies bought what the rep said, or more. One prescription is one box. <strong>Said:</strong> prescriptions a month. <strong>Sold:</strong> average boxes a month, ${span} closing; a pharmacy shared by several doctors is split between them.${line === "cns" ? (key === "office" ? " Each pharmacy's share of its area's Office boxes is counted." : " The Office share is not counted.") : ""} <strong>Judged:</strong> the doctor has a potential above zero and a pharmacy with a code. <strong>Sold vs said:</strong> the average over the rep's judged doctors; selling more than said counts as 100%.</p></div>
<div class="packs">${d.packs.map(([pk, h]) => `<img src="${u(pk)}" style="height:${h}px">`).join("")}</div></div>
<div class="base"><span>Sato Pharma &nbsp;·&nbsp; ${d.label}</span><span>www.satopharma.com</span></div>
<script>addEventListener("load",async()=>{document.documentElement.scrollHeight;await document.fonts.ready;const over=[...document.querySelectorAll(".nm,.ar,.lb,.k,.v,.y,.prods dt,.prods dd,.prods p,.leg span,.open,td,th,.rem p")].filter((e)=>e.scrollWidth>e.clientWidth+1).map((e)=>e.textContent.trim());for(const f of ["Inter","Playfair Display"])if(![...document.fonts].some((x)=>x.family.includes(f)&&x.status==="loaded"))over.push("font not loaded: "+f);for(const t of document.querySelectorAll("td,th")){const c=getComputedStyle(t),b=t.getBoundingClientRect(),g=document.createRange();g.selectNodeContents(t);for(const q of g.getClientRects())if(q.left<b.left+parseFloat(c.paddingLeft)-1||q.right>b.right-parseFloat(c.paddingRight)+1){over.push("out of line: "+t.textContent.trim());break;}}const cells=[...document.querySelectorAll("td")].filter((e)=>e.scrollHeight>e.clientHeight+1).map((e)=>"tall: "+e.textContent.trim());const box=(q)=>[...document.querySelectorAll(q)].map((e)=>e.getBoundingClientRect());const hit=(a,b)=>a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom;for(const [a,b] of [[".note p",".packs img"],[".rem b",".rem p"],[".rem b",".rem .k"],[".pct>b",".lead"],[".lead",".rem"],[".big",".pct>b"],[".big",".rem p"],[".note p",".base"]])for(const x of box(a))for(const y of box(b))if(hit(x,y))over.push(a+" overlaps "+b);document.body.setAttribute("data-h",String(Math.ceil(document.documentElement.scrollHeight)));document.body.setAttribute("data-over",encodeURIComponent(JSON.stringify(over.concat(cells))));});</script>
</body></html>`;
  return { html, rows, T, none, idle, groups, file: `${d.file}${key === "office" ? " (with Office share)" : ""}` };
}

const now = new Date(data.readAt);
const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(now);
const at = process.argv.indexOf("--out");
const out = at > 0 ? process.argv[at + 1] : `F:/Phoenix Workforce/Reports/Customer Potential Accuracy/${day}`;
mkdirSync(out, { recursive: true });
const { lines } = await load();
const work = mkdtempSync(join(tmpdir(), "accuracy-"));
const chrome = (args) => spawnSync(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars", `--user-data-dir=${join(work, "chrome")}`, "--virtual-time-budget=9000", ...args], { timeout: 90000, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const kept = existsSync(join(out, "totals.json")) ? JSON.parse(readFileSync(join(out, "totals.json"), "utf8")) : {};
const totals = kept.readAt === data.readAt ? kept : { readAt: data.readAt }; // --only redraws one line and keeps the rest
const ONLY = process.argv.indexOf("--only");
for (const [line, key] of [["anti_infective", "products"], ["cns", "office"], ["pedia", "products"]].filter(([l]) => ONLY < 0 || l === process.argv[ONLY + 1])) {
  const s = page(line, lines[line], key, now);
  // Everything adds up, or nothing is drawn: products to entries, reps to the raw doctors of the working territories.
  const seats = new Set(lines[line].seats.filter((x) => x.people.length).map((x) => x.seat));
  const raw = data.customers.filter((c) => seats.has(c.seatId) && c.codes && c.closed.length);
  if (raw.length !== s.T.judged || raw.reduce((t, c) => t + c[key].length, 0) !== s.T.entries) throw new Error(`${s.file}: the reps do not add up to the doctors read`);
  if (Object.values(s.T.by).reduce((t, v) => t + v.entries, 0) !== s.T.entries || Object.values(s.T.by).reduce((t, v) => t + v.accurate, 0) !== s.T.accurate) throw new Error(`${s.file}: the products do not add up`);
  if (s.rows.some((r) => r.judged > r.doctors)) throw new Error(`${s.file}: more judged than validated`);
  const html = join(work, `${line}-${key}.html`), shot = join(work, `${line}-${key}.png`), png = join(out, `${s.file} - Potential Accuracy - ${day}.png`);
  writeFileSync(html, s.html);
  const dom = chrome(["--window-size=1200,2000", "--dump-dom", pathToFileURL(html).href]).stdout ?? "";
  const H = Number(dom.match(/data-h="(\d+)"/)?.[1]), over = JSON.parse(decodeURIComponent(dom.match(/data-over="([^"]*)"/)?.[1] ?? "null"));
  if (!H || !over) throw new Error(`${s.file}: the page could not be measured`);
  if (over.length) throw new Error(`${s.file}: text cut or overflowing: ${over.join(" | ")}`);
  const run = chrome(["--force-device-scale-factor=2", `--window-size=1200,${H + 60}`, `--screenshot=${shot}`, pathToFileURL(html).href]);
  if (!existsSync(shot)) throw new Error(`${s.file}: no picture written. ${run.stderr}`);
  const tall = (H + 60) * 2, { gap, rows: strip } = await footStrip(shot, tall, DRESS[line].base);
  if (Math.abs(strip - 100) > 1) throw new Error(`${s.file}: the footer is cut (${strip} of 100 rows)`);
  await sharp(shot).extract({ left: 0, top: 0, width: 2400, height: tall - gap }).png().toFile(png);
  totals[s.file] = { reps: s.rows.length, doctors: s.T.doctors, judged: s.T.judged, entries: s.T.entries, accurate: s.T.accurate, products: s.T.by, noAccurate: s.none.map((r) => r.name), notEntered: s.idle.map((r) => r.name), rows: s.rows.map((r) => ({ name: r.name, areas: r.areas, doctors: r.doctors, judged: r.judged, entries: r.entries, accurate: r.accurate, soldOfSaid: shareOf(r), products: r.by })) };
  console.log(`${s.file}: ${s.rows.length} reps, ${s.T.doctors} doctors, ${s.T.judged} judged, ${s.T.accurate} of ${s.T.entries} accurate; none accurate ${s.none.length}\n  ${png} (${tall - gap}px tall)`);
}
writeFileSync(join(out, "totals.json"), JSON.stringify(totals, null, 1));
