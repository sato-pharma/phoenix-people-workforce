// The daily Customer potential picture, one per line, each in its own line's identity (owner, 16 Dec 2026).
//   node build.mjs [--out <folder>] [--today]   -> F:\Phoenix Workforce\Reports\Customer Potential Daily\<date>\ (--today: <date> 6pm\)
// Since 21 Dec 2026 it says three things, in plain words (owner: "very complicated i want in easy words to know who
// have finished, how many customers remaining, who filled pharmacies but not put potential ... super simple"):
//   which reps have FINISHED, how many customers each still has REMAINING, and how many of those already have their
//   pharmacies but NO POTENTIAL (the app's "Ready to fill": 2 or more linked pharmacies, no figure saved).
// The stages are the app's own potentialStage, so a rep's numbers here equal his own list's "Potential" filter.
// The old detailed sheet (Rx per product, system / by hand) is build.mjs.bak-20261221-detailed; Rx and the split
// still go to totals.json. Every figure comes from data.mjs (live production). A rep with nothing shows 0.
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

const GINKGO = `<svg class="gk" viewBox="0 0 220 192" fill="currentColor"><path d="M110 150L15.7 106.1A104 104 0 0 1 104.6 46.1L110 96L115.4 46.1A104 104 0 0 1 204.3 106.1Z"/><rect x="106.5" y="146" width="7" height="40"/></svg>`;
const HEX = `<svg class="gk" viewBox="0 0 240 200" fill="currentColor"><polygon points="118,38 171.7,69 171.7,131 118,162 64.3,131 64.3,69"/><polygon points="38,16 67.4,33 67.4,67 38,84 8.6,67 8.6,33"/><polygon points="204,114 233.4,131 233.4,165 204,182 174.6,165 174.6,131"/></svg>`;
const TICK = `<svg class="tk" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square"><path d="M3.5 10.5l4.5 4.5 8.5-9.5"/></svg>`;
const arc = (cx, c) => [150, 230, 310, 390, 470].map((r) => `<circle cx="${cx}" cy="560" r="${r}" fill="none" stroke="${c}" stroke-width="1"/>`).join("");

// done = potential filled; ready = pharmacies done, potential missing (the one to chase); NEED = still needs pharmacies.
const NEED = "#d3dae1";
const DRESS = {
  anti_infective: {
    file: "Anti-Infective", label: "Anti-Infective", stops: "#0b3685 0%,#052462 36%,#001641 70%,#000a26 100%", base: "#000a26", tint: "#eef2f8",
    l: "#d20000", r: "#0384db", eyebrow: "#67c2f6", mark: `<em></em>`, done: "#0253a6", ready: "#d20000", readyInk: "#c40000",
    texture: `<svg class="tex" style="opacity:.16" viewBox="0 0 1200 560" preserveAspectRatio="none">${arc(0, "#ff5c5c")}${arc(1200, "#63bcf4")}</svg>`,
    packs: [[`${AI}/royafloxacin-500-carton.png`, 132], [`${AI}/saginkgo-120-carton.png`, 128]],
  },
  cns: {
    file: "CNS", label: "CNS", stops: "#2f6b33 0%,#1d5226 36%,#0f3a1a 70%,#04210f 100%", base: "#04210f", tint: "#eff4ee",
    l: "#63b24a", r: "#e5732a", eyebrow: "#a7e08f", mark: GINKGO, done: "#3d7f2d", ready: "#e5732a", readyInk: "#c85d17",
    texture: `<img class="tex" style="opacity:.26" src="${u(`${CNS}/connectome-ranking.svg`)}">`,
    packs: [[`${HERE}/packs/intens.png`, 118], [`${HERE}/packs/forte.png`, 112]],
  },
  pedia: {
    file: "Pedia", label: "Pedia", stops: "#1c7f6c 0%,#136356 36%,#0a4645 70%,#032427 100%", base: "#032427", tint: "#edf5f3",
    l: "#c17e11", r: "#3eab95", eyebrow: "#a9e3d6", mark: HEX, done: "#2a7a69", ready: "#c17e11", readyInk: "#a96c08",
    texture: `<img class="tex" style="opacity:.5" src="${u(`${PED}/hexfield-ranking.svg`)}">`,
    packs: [[`${PED}/lacto-advanced-pair-cans.png`, 124], [`${PED}/ivyronc-syrup-pack.png`, 145], [`${PED}/guamusin-sachet-pack.png`, 104]],
  },
};

const tidyArea = (a) => String(a ?? "").replace(/\s+-\s*|\s*-\s+/g, " - ").replace(/([a-z])(\d)/g, "$1 $2").replace(/Port said/, "Port Said").trim();
const tidy = (name) => name.replace(/(^|\s)([a-z])/g, (_, e, c) => e + c.toUpperCase());
const KEYS = ["customers", "filled", "ready", "needs", "linked", "links", "waiting", "bySystem", "byHand"];

// One row per working rep; a rep on two territories is one row, two people on one territory are one row together.
export function rowsOf(line) {
  const byPeople = new Map();
  for (const s of line.seats) {
    if (!s.people.length) continue;
    const k = s.people.map((p) => p.hr).sort().join("+");
    const row = byPeople.get(k) ?? { dm: s.dm, name: s.people.map((p) => tidy(p.nick || p.full || "Unnamed employee")).join(" and "), areas: [], region: s.region ?? "", ...Object.fromEntries(KEYS.map((x) => [x, 0])), added: { links: 0, waiting: 0, linked: 0, filled: 0, entries: 0, rx: {} }, rx: {}, lastDay: null };
    row.areas.push(tidyArea(s.area));
    if (s.lastDay && !(row.lastDay >= s.lastDay)) row.lastDay = s.lastDay;
    for (const x of KEYS) row[x] += s[x];
    for (const [f, v] of Object.entries(s.rx)) row.rx[f] = (row.rx[f] ?? 0) + v;
    for (const x of ["links", "waiting", "linked", "filled", "entries"]) row.added[x] += s.added[x];
    for (const [f, v] of Object.entries(s.added.rx)) row.added.rx[f] = (row.added.rx[f] ?? 0) + v;
    byPeople.set(k, row);
  }
  return [...byPeople.values()].map((r) => ({ ...r, remaining: r.customers - r.filled, finished: r.customers > 0 && r.filled === r.customers, total: Object.values(r.rx).reduce((a, b) => a + b, 0), added: { ...r.added, total: Object.values(r.added.rx).reduce((a, b) => a + b, 0), any: r.added.links + r.added.waiting + r.added.entries > 0 } }));
}

// 100% only when every customer is done: 199 of 200 reads 99%, never a rounded 100.
const pctOf = (done, all) => (all ? (done === all ? 100 : Math.floor((done / all) * 100)) : null);
const share = (r) => (r.customers ? r.filled / r.customers : -1);
const byProgress = (a, b) => share(b) - share(a) || a.remaining - b.remaining || a.name.localeCompare(b.name);
const WORD = process.argv.includes("--today") ? "today" : "yesterday";

function page(line, now, yesterday, today) {
  const d = DRESS[line.code];
  const rows = rowsOf(line).sort(byProgress);
  const sumOf = (list) => Object.fromEntries(["customers", "filled", "ready", "needs", "remaining"].map((x) => [x, list.reduce((t, r) => t + r[x], 0)]).concat([["addedFilled", list.reduce((t, r) => t + r.added.filled, 0)]]));
  // Grouped under their DM (owner, 17 Dec 2026); teams and reps inside them, furthest along first.
  const teams = new Map();
  for (const r of rows) { const t = teams.get(r.dm.seat) ?? { dm: r.dm, rows: [] }; t.rows.push(r); teams.set(r.dm.seat, t); }
  const groups = [...teams.values()].map((t) => ({ ...t, S: sumOf(t.rows) }))
    .sort((a, b) => byProgress({ ...a.S, name: a.dm.region }, { ...b.S, name: b.dm.region }));
  const T = sumOf(rows);
  const finished = rows.filter((r) => r.finished).sort((a, b) => b.customers - a.customers || a.name.localeCompare(b.name));
  const chase = rows.filter((r) => r.ready > 0).sort((a, b) => b.ready - a.ready || b.remaining - a.remaining || a.name.localeCompare(b.name)).slice(0, 5);
  const chased = chase.reduce((t, r) => t + r.ready, 0);
  // Not started (owner, 21 Dec 2026: "flag zero-link reps"): customers, but not one pharmacy linked or waiting, nothing filled.
  const notStarted = rows.filter((r) => r.customers > 0 && r.links === 0 && r.waiting === 0 && r.filled === 0).sort((a, b) => b.customers - a.customers || a.name.localeCompare(b.name));
  // Stalled (owner, 21 Dec 2026: "flag 3-day stalls"): started, not finished, and no pharmacy linked and no figure
  // filled today or in the 3 days before it — his last one is older than that.
  const cutoff = new Date(Date.parse(`${today}T00:00:00Z`) - 3 * 86_400_000).toISOString().slice(0, 10);
  const stalled = rows.filter((r) => r.customers > 0 && !r.finished && r.lastDay && r.lastDay < cutoff).sort((a, b) => a.lastDay.localeCompare(b.lastDay) || b.remaining - a.remaining || a.name.localeCompare(b.name));
  const dayName = (day) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(new Date(`${day}T00:00:00Z`)).replace(",", "");
  const closest = rows.filter((r) => !r.finished && r.customers > 0).sort((a, b) => a.remaining - b.remaining || byProgress(a, b)).slice(0, 3);

  const fmt = (o) => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", ...o }).format(now);
  const on = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(`${yesterday}T00:00:00Z`)).replace(",", "");
  const seg = (v, c) => (v ? `<s style="flex:${v};background:${c}"></s>` : "");
  const bar = (x) => `<div class="bar">${seg(x.filled, d.done)}${seg(x.ready, d.ready)}${seg(x.needs, NEED)}</div>`;
  const cells = (x) => {
    const p = pctOf(x.filled, x.customers);
    return `<td><div class="pg">${bar(x)}<b>${p === null ? "&ndash;" : `${p}%`}</b></div></td>`
      + `<td class="dn"><b>${n(x.filled)}</b><small> of ${n(x.customers)}</small>${x.addedFilled ? `<i>+${n(x.addedFilled)} ${WORD}</i>` : ""}</td>`
      + `<td>${x.customers === 0 ? `<span class="z">No customers</span>` : x.remaining === 0 ? `<span class="ok">${TICK}Finished</span>` : `<b>${n(x.remaining)}</b>`}</td>`
      + `<td>${x.ready ? `<b class="rd">${n(x.ready)}</b>` : `<span class="z">0</span>`}</td>`;
  };
  const repRow = (r) => cells({ ...r, addedFilled: r.added.filled });
  const dmName = (dm) => (dm.people.length ? esc(dm.people.map((p) => tidy(p.nick || String(p.full ?? "").split(/\s+/).slice(0, 2).join(" "))).join(" and ")) + (dm.acting ? " <em>(acting)</em>" : "") : "<em>No DM yet</em>");
  const p = pctOf(T.filled, T.customers) ?? 0;

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="stylesheet" href="${u(`${CNS}/fonts/fonts.css`)}"><style>
*{margin:0;padding:0;box-sizing:border-box}html,body{width:1200px;background:#fff}body{font-family:Inter,sans-serif;-webkit-font-smoothing:antialiased;color:#0a1322;font-variant-numeric:tabular-nums lining-nums}
.field{position:relative;height:330px;overflow:hidden;background:radial-gradient(1300px 640px at 50% 26%,${d.stops})}
.tex{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.grain{position:absolute;inset:0;width:100%;height:100%;opacity:.055;mix-blend-mode:overlay}
.vig{position:absolute;inset:0;background:radial-gradient(1000px 560px at 50% 46%,rgba(0,0,0,0) 40%,rgba(0,0,0,.36) 100%)}
.fr1{position:absolute;inset:22px;border:1px solid rgba(255,255,255,.15)}.fr2{position:absolute;inset:28px;border:1px solid rgba(255,255,255,.055)}
.logo{position:absolute;left:56px;top:54px;height:56px}
.seal{position:absolute;right:56px;top:50px;width:108px;height:108px;border:1px solid rgba(255,255,255,.3);background:rgba(0,0,0,.26);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px}
.seal b{font:500 42px/1 'Playfair Display',serif;font-variant-numeric:lining-nums;color:#fff}.seal i{width:34px;height:2px;background:linear-gradient(90deg,${d.l} 50%,${d.r} 50%)}.seal span{font-size:11px;font-weight:700;letter-spacing:.2em;margin-right:-.2em;color:rgba(255,255,255,.78)}
.head{position:absolute;left:0;right:0;top:64px;text-align:center}.eyebrow{color:${d.eyebrow};font-size:15px;font-weight:700;letter-spacing:.34em;text-indent:.34em;text-transform:uppercase}
.evt{margin-top:52px;font:500 80px/1.04 'Playfair Display',serif;letter-spacing:.02em;color:#fff}
.rs{margin:22px auto 0;width:320px;display:flex;align-items:center}.rs s{flex:1;height:2px}.rs s:first-child{background:linear-gradient(90deg,transparent,${d.l})}.rs s:last-child{background:linear-gradient(90deg,${d.r},transparent)}
.rs em{width:8px;height:8px;background:#fff;transform:rotate(45deg);margin:0 12px}.rs .gk{width:36px;height:31px;margin:0 12px;color:#fff}
.seam{height:8px;background:linear-gradient(90deg,${d.l} 50%,${d.r} 50%)}
.sum{padding:52px 56px 46px}
.top{display:flex;align-items:flex-end;justify-content:space-between}
.k{font-size:13px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:#63707a;white-space:nowrap}
.pct{display:flex;align-items:flex-end;gap:28px}.pct>b{font:500 132px/1 'Playfair Display',serif;font-variant-numeric:lining-nums;color:${d.base}}.pct>b span{font-size:66px;margin-left:4px}
.lead .v{margin-top:12px;font-size:23px;line-height:1.3;font-weight:500;white-space:nowrap}.lead .v b{font-weight:700}
.lead .y{margin-top:8px;font-size:16px;font-weight:600;color:${d.done};white-space:nowrap}
.rem{text-align:right}.rem b{display:block;margin-top:6px;font:500 96px/1 'Playfair Display',serif;font-variant-numeric:lining-nums;color:${d.base}}.rem p{margin-top:8px;font-size:16px;font-weight:500;color:#63707a;white-space:nowrap}
.big{display:flex;gap:3px;height:28px;margin-top:40px;background:#eef1f4}.big s,.bar s{display:block;min-width:3px}
.three{display:grid;grid-template-columns:1fr 1fr 1fr;margin-top:26px}
.three div{padding:0 0 0 22px;border-left:1px solid #dfe5ea}.three div:first-child{padding-left:0;border-left:0}
.three dt{display:flex;align-items:center;gap:10px;font-size:15px;font-weight:700;color:#2c3740;white-space:nowrap}.three dt u{display:block;width:14px;height:14px;flex:none}
.three dd{margin-top:8px;font-size:40px;font-weight:700;line-height:1}.three p{margin-top:7px;font-size:15px;font-weight:500;color:#63707a;white-space:nowrap}
.three .r dd{color:${d.readyInk}}
.ch{margin:0 44px;padding:30px 12px 36px;border-top:2px solid ${d.base}}
.ch h2{display:flex;align-items:center;gap:12px;font-size:15px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:${d.base};white-space:nowrap}.ch h2 u{display:block;width:14px;height:14px;flex:none;background:${d.ready}}.ch h2 span{margin-left:auto;letter-spacing:.04em;text-transform:none;font-size:16px;color:#63707a}
.ch ol{list-style:none;display:grid;grid-template-columns:repeat(5,1fr);gap:12px;margin-top:20px}.ch li{padding:12px 14px 15px;border:1px solid #dfe5ea;border-top:4px solid ${d.ready}}
.ch li b{display:block;font-size:38px;font-weight:700;line-height:1.05;color:${d.readyInk}}.ch li .cn{display:block;margin-top:6px;font-size:18px;font-weight:700;line-height:1.25}.ch li .ca{display:block;margin-top:3px;font-size:14px;font-weight:500;line-height:1.3;color:#63707a}
.ch .none{margin-top:16px;font-size:19px;line-height:1.5;font-weight:500;color:#2c3740}
.ns{margin:0 44px;padding:30px 12px 36px;border-top:2px solid ${d.base}}
.ns h2{display:flex;align-items:center;gap:12px;font-size:15px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:${d.base};white-space:nowrap}.ns h2 u{display:block;width:14px;height:14px;flex:none;background:${NEED};border:1px solid #9aa5ae}.ns h2 span{margin-left:auto;letter-spacing:.04em;text-transform:none;font-size:16px;color:#63707a}
.ns ul{list-style:none;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:20px}
.ns li{padding:13px 16px 14px;border:1px solid #dfe5ea;border-left:4px solid #4c5963;background:#f4f6f8}
.ns li b{display:block;font-size:20px;font-weight:700;white-space:nowrap;overflow:hidden}.ns li span{display:block;margin-top:4px;font-size:14px;font-weight:500;color:#63707a;white-space:nowrap;overflow:hidden}
.ns .none{margin-top:16px;font-size:19px;line-height:1.5;font-weight:500;color:#2c3740}
.fin{margin:0 44px;padding:30px 12px 36px;border-top:2px solid ${d.base}}
.fin h2{display:flex;align-items:center;gap:12px;font-size:15px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:${d.base};white-space:nowrap}.fin h2 .tk{width:20px;height:20px;color:${d.done}}.fin h2 span{margin-left:auto;letter-spacing:.04em;text-transform:none;font-size:16px;color:#63707a}
.fin ul{list-style:none;display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;margin-top:20px}
.fin li{padding:13px 16px 14px;border:1px solid #dfe5ea;border-left:4px solid ${d.done};background:${d.tint}}
.fin li b{display:block;font-size:20px;font-weight:700;white-space:nowrap;overflow:hidden}.fin li span{display:block;margin-top:4px;font-size:14px;font-weight:500;color:#63707a;white-space:nowrap;overflow:hidden}
.fin .none{margin-top:16px;font-size:19px;line-height:1.5;font-weight:500;color:#2c3740}.fin .none b{font-weight:700}
table{margin:0 44px;width:1112px;table-layout:fixed;border-collapse:collapse}
th{height:70px;vertical-align:bottom;padding:0 12px 13px;font-size:14px;font-weight:700;line-height:1.3;letter-spacing:.08em;text-transform:uppercase;color:#4c5963;text-align:right;border-bottom:2px solid ${d.base}}
td{height:96px;padding:0 12px;text-align:right;border-bottom:1px solid #e4e9ee}
th:first-child,td:first-child{text-align:left;padding-left:12px}th:nth-child(2),td:nth-child(2){text-align:left}th:last-child,td:last-child{padding-right:14px}
.nm{display:block;font-size:25px;font-weight:600;line-height:1.15;white-space:nowrap;overflow:hidden}.ar{display:block;margin-top:4px;font-size:16px;font-weight:500;color:#63707a;white-space:nowrap;overflow:hidden}
.pg{display:flex;align-items:center;gap:14px}.bar{flex:1;height:16px;display:flex;gap:2px;background:#eef1f4}.pg b{width:72px;text-align:right;font-size:24px;font-weight:700;color:${d.base}}
td>b{font-size:33px;font-weight:700}td small{font-size:19px;font-weight:500;color:#63707a}td i{display:block;margin-top:3px;font-style:normal;font-size:16px;font-weight:700;color:${d.done};white-space:nowrap}
td>b.rd{color:${d.readyInk}}.z{font-size:25px;font-weight:500;color:#9aa5ae}
.ok{display:inline-flex;align-items:center;gap:8px;font-size:22px;font-weight:700;color:${d.done};white-space:nowrap}.ok .tk{width:21px;height:21px}
tr.dm td{height:92px;background:${d.tint};border-top:2px solid ${d.base};border-bottom:1px solid ${d.base}}
tr.dm .lb{display:block;font-size:13px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:#63707a;white-space:nowrap;overflow:hidden}tr.dm .nm{margin-top:4px;font-size:23px;font-weight:700;color:${d.base}}tr.dm .nm em{font-style:normal;font-weight:500;color:#63707a}
.foot{position:relative;height:210px;overflow:hidden}.wm{position:absolute;right:6px;top:18px;width:280px;opacity:.1}
.note{position:absolute;left:56px;top:36px;width:${d.packs.length > 2 ? 480 : 560}px}.note b{display:block;font-size:12.5px;letter-spacing:.2em;text-transform:uppercase;color:#63707a}.note p{margin-top:10px;font-size:16.5px;line-height:1.5;font-weight:500;color:#2c3740}.note p strong{font-weight:700;color:#0a1322}
.packs{position:absolute;right:66px;bottom:22px;display:flex;align-items:flex-end;gap:26px}.packs img{display:block}
.base{height:50px;background:${d.base};display:flex;align-items:center;justify-content:space-between;padding:0 56px;color:rgba(255,255,255,.74);font-size:12.5px;font-weight:600;letter-spacing:.2em;text-transform:uppercase}
</style></head><body>
<div class="field">${d.texture}<svg class="grain"><filter id="g"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="4"/></filter><rect width="100%" height="100%" filter="url(#g)"/></svg><div class="vig"></div><div class="fr1"></div><div class="fr2"></div>
<img class="logo" src="${u(`${CNS}/sato-pharma-reverse.png`)}"><div class="seal"><b>${fmt({ day: "2-digit" })}</b><i></i><span>${fmt({ month: "short" }).slice(0, 3).toUpperCase()} ${fmt({ year: "2-digit" })}</span></div>
<div class="head"><div class="eyebrow">${d.label} line</div><div class="evt">Customer Potential</div><div class="rs"><s></s>${d.mark}<s></s></div></div></div><div class="seam"></div>
<section class="sum"><div class="top"><div class="pct"><b>${p}<span>%</span></b><div class="lead"><p class="k">Done so far</p><p class="v"><b>${n(T.filled)}</b> of <b>${n(T.customers)}</b> customers have their potential filled</p><p class="y">${T.addedFilled ? `+${n(T.addedFilled)} done ${WORD === "today" ? "today so far" : `yesterday, ${on}`}` : `Nothing new ${WORD === "today" ? "today so far" : `yesterday, ${on}`}`}</p></div></div>
<div class="rem"><p class="k">Remaining</p><b>${n(T.remaining)}</b><p>customers still to do</p></div></div>
<div class="big">${seg(T.filled, d.done)}${seg(T.ready, d.ready)}${seg(T.needs, NEED)}</div>
<dl class="three"><div><dt><u style="background:${d.done}"></u>Done</dt><dd>${n(T.filled)}</dd><p>potential filled</p></div><div class="r"><dt><u style="background:${d.ready}"></u>Pharmacies done, potential missing</dt><dd>${n(T.ready)}</dd><p>can be filled now</p></div><div><dt><u style="background:${NEED}"></u>Still need pharmacies</dt><dd>${n(T.needs)}</dd><p>fewer than 2 pharmacies linked</p></div></dl></section>
<section class="ch"><h2><u></u>Chase today: pharmacies done, potential missing${chase.length ? `<span>${n(chased)} of ${n(T.ready)} are with ${chase.length === 1 ? "this rep" : `these ${chase.length} reps`}</span>` : ""}</h2>${chase.length ? `<ol>${chase.map((r) => `<li><b>${n(r.ready)}</b><span class="cn">${esc(r.name)}</span><span class="ca">${esc(r.areas.join(" and "))}</span></li>`).join("")}</ol>` : `<p class="none">Nobody to chase: every customer with 2 pharmacies has a potential.</p>`}</section>
<section class="ns"><h2><u></u>Not started: no pharmacy linked yet<span>${n(notStarted.length)} of ${n(rows.length)} reps</span></h2>${notStarted.length ? `<ul>${notStarted.map((r) => `<li><b>${esc(r.name)}</b><span>${esc(r.areas.join(" and "))} · ${n(r.customers)} customers</span></li>`).join("")}</ul>` : `<p class="none">Everyone has started: every rep has at least one pharmacy linked.</p>`}</section>
<section class="ns"><h2><u></u>Stalled: nothing new in 3 days<span>${n(stalled.length)} of ${n(rows.length)} reps</span></h2>${stalled.length ? `<ul>${stalled.map((r) => `<li><b>${esc(r.name)}</b><span>${esc(r.areas.join(" and "))}</span><span>Last on ${dayName(r.lastDay)} · ${n(r.remaining)} left</span></li>`).join("")}</ul>` : `<p class="none">Nobody has stalled: every rep who started added something in the last 3 days.</p>`}</section>
<section class="fin"><h2>${TICK}Finished: every customer done<span>${n(finished.length)} of ${n(rows.length)} reps</span></h2>${finished.length ? `<ul>${finished.map((r) => `<li><b>${esc(r.name)}</b><span>${esc(r.areas.join(" and "))} · ${n(r.customers)} customers</span></li>`).join("")}</ul>` : `<p class="none">Nobody has finished yet. Closest: ${closest.map((r) => `<b>${esc(r.name)}</b>, ${n(r.remaining)} left`).join(" · ")}.</p>`}</section>
<table><colgroup><col style="width:30%"><col style="width:24%"><col style="width:15%"><col style="width:13%"><col style="width:18%"></colgroup>
<thead><tr><th>Medical representative</th><th>Progress</th><th>Done</th><th>Remaining</th><th>Pharmacies done,<br>potential missing</th></tr></thead>
<tbody>${groups.map((g) => `<tr class="dm"><td><span class="lb">DM · ${esc(g.dm.region)} · ${n(g.rows.length)} ${g.rows.length === 1 ? "rep" : "reps"}</span><span class="nm">${dmName(g.dm)}</span></td>${cells(g.S)}</tr>` + g.rows.map((r) => `<tr><td><span class="nm">${esc(r.name)}</span><span class="ar">${esc(r.areas.join(" and "))}</span></td>${repRow(r)}</tr>`).join("")).join("")}</tbody></table>
<div class="foot"><img class="wm" src="${u(`${CNS}/sato-arabic-navy.png`)}"><div class="note"><b>${fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" })}, ${fmt({ hour: "numeric", minute: "2-digit", hour12: true }).toUpperCase()}</b><p>Each rep's validated PM customers. <strong>Done:</strong> potential filled. <strong>Pharmacies done, potential missing:</strong> 2 or more pharmacies linked, so the potential can be filled now. <strong>Still need pharmacies:</strong> fewer than 2 linked.</p></div>
<div class="packs">${d.packs.map(([pk, h]) => `<img src="${u(pk)}" style="height:${h}px">`).join("")}</div></div>
<div class="base"><span>Sato Pharma &nbsp;·&nbsp; ${d.label}</span><span>www.satopharma.com</span></div>
<script>addEventListener("load",()=>{const over=[...document.querySelectorAll(".nm,.ar,.lb,.k,.v,.y,.three dt,.three p,.fin h2,.ch h2,.ns h2,.fin li b,.fin li span,.ns li b,.ns li span,td i,.ok,.rem p")].filter((e)=>e.scrollWidth>e.clientWidth+1).map((e)=>e.textContent.trim());const cells=[...document.querySelectorAll("td")].filter((e)=>e.scrollHeight>e.clientHeight+1).map((e)=>e.textContent.trim());const box=(q)=>[...document.querySelectorAll(q)].map((e)=>e.getBoundingClientRect());const hit=(a,b)=>a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom;for(const [a,b] of [[".note p",".packs img"],[".rem b",".rem p"],[".rem b",".rem .k"],[".pct>b",".lead"],[".lead",".rem"],[".big",".pct>b"],[".big",".rem p"]])for(const x of box(a))for(const y of box(b))if(hit(x,y))over.push(a+" overlaps "+b);document.body.setAttribute("data-h",String(Math.ceil(document.documentElement.scrollHeight)));document.body.setAttribute("data-over",encodeURIComponent(JSON.stringify(over.concat(cells))));});</script>
</body></html>`;
  return { html, T, rows, finished, chase, notStarted, stalled, groups, file: d.file };
}

const now = new Date();
const { today, yesterday, lines } = await load();
const at = process.argv.indexOf("--out");
// The 6 pm run (--today) writes beside the morning one, never over it (owner, 21 Dec 2026: "Add 6 pm update").
const out = at > 0 ? process.argv[at + 1] : `F:/Phoenix Workforce/Reports/Customer Potential Daily/${today}${WORD === "today" ? " 6pm" : ""}`;
mkdirSync(out, { recursive: true });
const totals = { readAt: now.toISOString() };
const work = mkdtempSync(join(tmpdir(), "potential-"));
const chrome = (args) => spawnSync(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars", `--user-data-dir=${join(work, "chrome")}`, "--virtual-time-budget=9000", ...args], { timeout: 90000, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
for (const code of Object.keys(DRESS)) {
  const line = lines[code];
  if (!line) { console.log(`${code}: line not open, skipped`); continue; }
  const s = page(line, now, yesterday, today);
  // The rows must add up to the raw seats, and every customer is in exactly one stage, or nothing is drawn.
  const raw = line.seats.filter((x) => x.people.length);
  const rawOf = (k) => raw.reduce((t, x) => t + x[k], 0);
  if (rawOf("customers") !== s.T.customers || rawOf("filled") !== s.T.filled || rawOf("ready") !== s.T.ready) throw new Error(`${code}: totals do not reconcile`);
  if (s.T.filled + s.T.ready + s.T.needs !== s.T.customers || s.T.remaining !== s.T.ready + s.T.needs) throw new Error(`${code}: the stages do not add up to the customers`);
  if (s.rows.some((r) => r.ready + r.needs !== r.remaining || r.ready < 0 || r.needs < 0)) throw new Error(`${code}: a rep's stages do not add up`);
  const html = join(work, `${code}.html`), shot = join(work, `${code}.png`), png = join(out, `${s.file} - Customer Potential - ${today}.png`);
  writeFileSync(html, s.html);
  // Pass 1 measures the page's real height and anything cut; pass 2 draws it at exactly that height.
  const dom = chrome(["--window-size=1200,2000", "--dump-dom", pathToFileURL(html).href]).stdout ?? "";
  const H = Number(dom.match(/data-h="(\d+)"/)?.[1]);
  const over = JSON.parse(decodeURIComponent(dom.match(/data-over="([^"]*)"/)?.[1] ?? "null"));
  if (!H || !over) throw new Error(`${code}: the page could not be measured`);
  if (over.length) throw new Error(`${code}: text cut or overflowing: ${over.join(" | ")}`);
  const run = chrome(["--force-device-scale-factor=2", `--window-size=1200,${H}`, `--screenshot=${shot}`, pathToFileURL(html).href]);
  if (!existsSync(shot)) throw new Error(`${code}: no picture written. ${run.stderr}`);
  const b = readFileSync(shot); // PNG header: width at 16, height at 20
  if (b.readUInt32BE(16) !== 2400 || b.readUInt32BE(20) !== H * 2) throw new Error(`${code}: wrong size`);
  copyFileSync(shot, png); // only a picture made by THIS run ever reaches the folder
  const T = s.rows.reduce((t, r) => { for (const k of ["links", "waiting", "bySystem", "byHand", "linked", "total"]) t[k] = (t[k] ?? 0) + r[k]; for (const [f, v] of Object.entries(r.rx)) t.rx[f] = (t.rx[f] ?? 0) + v; return t; }, { rx: {} });
  totals[s.file] = {
    reps: s.rows.length, customers: s.T.customers, filled: s.T.filled, remaining: s.T.remaining, ready: s.T.ready, needs: s.T.needs,
    finished: s.finished.map((r) => r.name), notStarted: s.notStarted.map((r) => ({ name: r.name, customers: r.customers })), stalled: s.stalled.map((r) => ({ name: r.name, lastDay: r.lastDay, remaining: r.remaining })), chase: s.chase.map((r) => ({ name: r.name, ready: r.ready })), ...T,
    yesterday: { day: yesterday, filled: s.T.addedFilled, moved: s.rows.filter((r) => r.added.any).length, links: s.rows.reduce((t, r) => t + r.added.links, 0) },
    rows: s.rows.map(({ name, customers, filled, remaining, ready, needs, finished, linked, links, waiting, bySystem, byHand, total, rx, added }) => ({ name, customers, filled, remaining, ready, needs, finished, linked, links, waiting, bySystem, byHand, total, rx, added })),
  };
  console.log(`${s.file}: ${s.rows.length} reps, ${s.T.customers} customers, ${s.T.filled} done (${pctOf(s.T.filled, s.T.customers)}%), ${s.T.remaining} remaining = ${s.T.ready} pharmacies done but potential missing + ${s.T.needs} still need pharmacies; finished ${s.finished.length}: ${s.finished.map((r) => r.name).join(", ") || "nobody"}; not started ${s.notStarted.length}: ${s.notStarted.map((r) => r.name).join(", ") || "nobody"}; stalled ${s.stalled.length}: ${s.stalled.map((r) => `${r.name} (last ${r.lastDay})`).join(", ") || "nobody"}; chase: ${s.chase.map((r) => `${r.name} ${r.ready}`).join(", ") || "nobody"}; +${s.T.addedFilled} done ${yesterday}\n  ${png} (${H * 2}px tall)`);
}
writeFileSync(join(out, "totals.json"), JSON.stringify(totals, null, 1));
