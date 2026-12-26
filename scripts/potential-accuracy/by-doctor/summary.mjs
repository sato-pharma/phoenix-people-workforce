// ONE SUMMARY PICTURE PER LINE of the by-doctor files (owner, 26 Dec 2026: "a premium polished picture summarizing each line").
//   node summary.mjs <shape.json> <folder> [--only cns|pedia|anti_infective]
// Few things, measured distances (his "classy" ruling, 25 Dec): two figures, one bar, three small tables. Every figure is
// the files' own: accuracy = sold / input, 100% at most, and an average over inputs. Never boxes added across products.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { CHROME, CNS, DRESS, RED, css, esc, n, sharp, u } from "../shell.mjs";
const D = JSON.parse(readFileSync(process.argv[2], "utf8")), out = process.argv[3], ONLY = process.argv.indexOf("--only");
mkdirSync(out, { recursive: true });
const month = (p) => new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(new Date(`${p}-01T00:00:00Z`));
const now = new Date(D.readAt), fmt = (o) => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", ...o }).format(now);
const WHITE_GROUND = "#c3ccd4", GREY = "#66737e";
const acc = (l, k) => (100 * l.reduce((t, p) => t + Math.min(1, p[k] / p.said), 0)) / l.length;
// Never rounded up to 100, never a zero for something that sold.
const pct = (v) => (v === 0 ? "0" : v < 0.05 ? "<0.1" : v < 100 && v > 99.94 ? "99.9" : v.toFixed(1)) + "%";
const work = mkdtempSync(join(tmpdir(), "summary-"));
const chrome = (args) => spawnSync(CHROME, ["--headless=new", "--disable-gpu", "--hide-scrollbars", `--user-data-dir=${join(work, "chrome")}`, "--virtual-time-budget=9000", ...args], { timeout: 90000, encoding: "utf8", maxBuffer: 1 << 26 });
const facts = {};
for (const [line, L] of Object.entries(D.lines)) {
  if (ONLY > 0 && process.argv[ONLY + 1] !== line) continue;
  const d = DRESS[line], last = month(L.months.at(-1)), first = month(L.months[0]), many = L.months.length;
  const of = (reps) => reps.flatMap((r) => r.doctors.filter((x) => x.judged).flatMap((x) => x.products));
  const all = of(L.reps), reached = all.filter((p) => p.avg >= p.said).length, none = all.filter((p) => p.noneAvg).length, less = all.length - reached - none;
  const row = (l) => ({ inputs: l.length, last: acc(l, "last"), avg: acc(l, "avg"), reached: l.filter((p) => p.avg >= p.said).length });
  const names = [...new Set(all.map((p) => p.name))].map((name) => ({ name, ...row(all.filter((p) => p.name === name)) })).sort((a, b) => b.avg - a.avg);
  const reps = L.reps.map((r) => ({ name: r.name, area: r.areas.join(" and "), ...row(of([r])) })).filter((r) => r.inputs).sort((a, b) => b.avg - a.avg || b.last - a.last || a.name.localeCompare(b.name));
  const teams = [...Map.groupBy(L.reps, (r) => r.team)].map(([team, l]) => ({ name: l[0].dm === "No DM yet" ? "No district manager yet" : l[0].dm, team, reps: l.length, ...row(of(l)) })).sort((a, b) => b.avg - a.avg);
  if (teams.reduce((t, x) => t + x.inputs, 0) !== all.length || names.reduce((t, x) => t + x.inputs, 0) !== all.length || reps.reduce((t, x) => t + x.inputs, 0) !== all.length) throw new Error(`${line}: the tables do not add up`);
  const two = (x) => `<td class="q">${esc(pct(x.last))}</td><td class="q m">${esc(pct(x.avg))}</td>`;
  const list = (title, l) => `<div><h2>${title}</h2><table class="rep"><colgroup><col><col style="width:104px"><col style="width:112px"></colgroup><thead><tr><th></th><th>${last}</th><th>Average</th></tr></thead><tbody>${l.map((r) => `<tr><td><b>${esc(r.name)}</b><i>${esc(r.area)}</i></td>${two(r)}</tr>`).join("")}</tbody></table></div>`;
  const seg = (v, c) => (v ? `<s style="flex:${v};background:${c}"></s>` : "");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="stylesheet" href="${u(`${CNS}/fonts/fonts.css`)}"><style>${css(d)}
.field{height:296px}.evt{margin-top:40px;font-size:76px}.head{top:54px}.rs{margin-top:18px;height:31px}.logo{top:50px}.seal{top:46px}
main{padding:56px 64px 0}
.two{display:grid;grid-template-columns:1fr 1fr;column-gap:64px}.two>div+div{border-left:1px solid #dfe5ea;padding-left:64px}
.two p{font-size:21px;font-weight:600;color:#2c3740;white-space:nowrap}.two b{display:block;margin-top:12px;font:500 124px/1 'Playfair Display',serif;font-variant-numeric:lining-nums;letter-spacing:-.01em;color:${d.base}}.two b span{font-size:62px;margin-left:6px}
.say{margin-top:32px;white-space:nowrap;font-size:18.5px;line-height:1.5;font-weight:500;color:${GREY}}
.stack{display:flex;gap:3px;height:20px;margin-top:20px}.stack s{display:block;min-width:4px}
.key{display:grid;grid-template-columns:auto auto auto;justify-content:space-between;margin-top:16px;font-size:18px;font-weight:500;color:#2c3740}.key span{display:flex;align-items:center;gap:10px;white-space:nowrap}.key u{width:14px;height:14px}.key b{font-weight:700}
h2{font-size:22px;font-weight:700;color:${d.base};white-space:nowrap}
section{margin-top:56px}table{margin:0;width:100%}
th{height:36px;padding:0 0 10px;font-size:15px;font-weight:600;letter-spacing:0;text-transform:none;color:${GREY};border-bottom:2px solid ${d.base};white-space:nowrap}
td{height:56px;padding:0;border:0;font-size:20px;font-weight:500;white-space:nowrap}tbody tr:nth-child(even) td{background:#f3f5f7}
th:nth-child(2),td:nth-child(2){text-align:right}td:first-child,th:first-child{padding-left:16px}td:last-child,th:last-child{padding-right:16px}
td>b{font-size:20px;font-weight:600}td em{font-style:normal;font-weight:500;color:${GREY};font-size:18px;margin-left:10px}td i{margin-top:2px;font-size:16px;font-weight:500;color:${GREY}}
td.q{font-weight:500}td.m{font-weight:700;color:${d.base}}
.sideby{display:grid;grid-template-columns:1fr 1fr;column-gap:48px}.rep td{height:68px}
.foot{height:212px;margin-top:40px}.base{padding:0 64px}.logo{left:64px}.seal{right:64px}.note{left:64px;top:16px;width:${d.packs.length > 2 ? 560 : 600}px}.note p{margin-top:0;font-size:16.5px;color:${GREY}}.packs{right:64px;bottom:0}
</style></head><body>
<div class="field">${d.texture}<div class="vig"></div><div class="fr1"></div>
<img class="logo" src="${u(`${CNS}/sato-pharma-reverse.png`)}"><div class="seal"><b>${fmt({ day: "2-digit" })}</b><i></i><span>${fmt({ month: "short" }).slice(0, 3).toUpperCase()} ${fmt({ year: "2-digit" })}</span></div>
<div class="head"><div class="eyebrow">${d.label} line</div><div class="evt">Potential Accuracy</div><div class="rs"><s></s>${d.mark}<s></s></div></div></div><div class="seam"></div>
<main>
<div class="two"><div><p>${last} closing</p><b data-k="last">${pct(acc(all, "last")).slice(0, -1)}<span>%</span></b></div><div><p>Average, ${first} to ${last}</p><b data-k="avg">${pct(acc(all, "avg")).slice(0, -1)}<span>%</span></b></div></div>
<p class="say">How much of each rep input was really sold: ${n(L.reps.length)} reps, ${n(all.length)} inputs. An input is one doctor and one product.</p>
<section><h2>The inputs, on the average of ${many} months</h2>
<div class="stack">${seg(reached, d.done)}${seg(less, RED)}${seg(none, WHITE_GROUND)}</div>
<div class="key"><span><u style="background:${d.done}"></u>Sold the input or more <b>${n(reached)}</b></span><span><u style="background:${RED}"></u>Sold less <b>${n(less)}</b></span><span><u style="background:${WHITE_GROUND}"></u>Pharmacies bought none of it <b>${n(none)}</b></span></div></section>
<section><h2>Products</h2><table class="prod"><colgroup><col><col style="width:180px"><col style="width:220px"><col style="width:150px"><col style="width:150px"></colgroup><thead><tr><th></th><th>Inputs</th><th>Reached on average</th><th>${last}</th><th>Average</th></tr></thead><tbody>${names.map((p) => `<tr><td><b>${esc(p.name)}</b></td><td>${n(p.inputs)}</td><td>${n(p.reached)}</td>${two(p)}</tr>`).join("")}</tbody></table></section>
<section><h2>District managers</h2><table class="dms"><colgroup><col><col style="width:180px"><col style="width:220px"><col style="width:150px"><col style="width:150px"></colgroup><thead><tr><th></th><th>Reps</th><th>Inputs</th><th>${last}</th><th>Average</th></tr></thead><tbody>${teams.map((t) => `<tr><td><b>${esc(t.name)}</b><em>${esc(t.team)}</em></td><td>${n(t.reps)}</td><td>${n(t.inputs)}</td>${two(t)}</tr>`).join("")}</tbody></table></section>
<section class="sideby">${list("Highest five reps", reps.slice(0, 5))}${list("Lowest five reps", reps.slice(-5).reverse())}</section>
</main>
<div class="foot"><div class="note"><p>Accuracy is the boxes sold by the doctor's linked pharmacies, divided by the rep's input a month. The same or more counts as 100%. The average is ${many} months added up and divided by ${many}. A pharmacy shared by several doctors is split between them.${line === "cns" ? " The Office share is counted." : ""} Read on ${fmt({ day: "numeric", month: "long", year: "numeric" })}, ${fmt({ hour: "numeric", minute: "2-digit", hour12: true }).toUpperCase()}.</p></div>
<div class="packs">${d.packs.map(([pk, h]) => `<img src="${u(pk)}" style="height:${h}px">`).join("")}</div></div>
<div class="base"><span>Sato Pharma &nbsp;·&nbsp; ${d.label}</span><span>www.satopharma.com</span></div>
<script>addEventListener("load",async()=>{await document.fonts.ready;const over=[];for(const e of document.querySelectorAll("td,th,h2,.two p,.key span,.eyebrow,.say"))if(e.scrollWidth>e.clientWidth+1)over.push("cut: "+e.textContent.trim());for(const f of ["Inter","Playfair Display"])if(![...document.fonts].some((x)=>x.family.includes(f)&&x.status==="loaded"))over.push("font not loaded: "+f);
for(const t of document.querySelectorAll("td,th")){const b=t.getBoundingClientRect(),g=document.createRange();g.selectNodeContents(t);for(const q of g.getClientRects())if(q.left<b.left-1||q.right>b.right+1){over.push("out: "+t.textContent.trim());break;}}
const box=(q)=>[...document.querySelectorAll(q)].map((e)=>e.getBoundingClientRect()),hit=(a,b)=>a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom;for(const [a,b] of [[".note p",".packs img"],[".note p",".base"],[".packs img",".base"],[".key span",".stack"]])for(const x of box(a))for(const y of box(b))if(hit(x,y))over.push(a+" overlaps "+b);const ks=box(".key span");for(let i=1;i<ks.length;i++)if(ks[i].left-ks[i-1].right<20)over.push("key too tight");
const cell=(q)=>[...document.querySelectorAll(q+" tbody tr")].map((r)=>[...r.cells].map((c)=>(c.querySelector("b")??c).textContent.trim()));document.body.setAttribute("data-shown",encodeURIComponent(JSON.stringify({last:document.querySelector('[data-k=last]').textContent,avg:document.querySelector('[data-k=avg]').textContent,key:[...document.querySelectorAll(".key b")].map((e)=>e.textContent),products:cell(".prod"),teams:cell(".dms"),reps:cell(".rep")})));
document.body.setAttribute("data-h",String(Math.ceil(document.querySelector(".base").getBoundingClientRect().bottom)));document.body.setAttribute("data-over",encodeURIComponent(JSON.stringify(over)));});</script></body></html>`;
  const file = join(work, `${line}.html`), shot = join(work, `${line}.png`), png = join(out, `${L.file} - Potential accuracy summary - ${fmt({ day: "numeric" })} ${fmt({ month: "short" })} ${fmt({ year: "numeric" })}.png`);
  writeFileSync(file, html);
  const dom = chrome(["--window-size=1200,2600", "--dump-dom", pathToFileURL(file).href]).stdout ?? "", H = Number(dom.match(/data-h="(\d+)"/)?.[1]), read = (k) => JSON.parse(decodeURIComponent(dom.match(new RegExp(`data-${k}="([^"]*)"`))?.[1] ?? "null"));
  const over = read("over"); if (!H || !over) throw new Error(`${line}: the page could not be measured`); if (over.length) throw new Error(`${line}: ${over.join(" | ")}`);
  chrome(["--force-device-scale-factor=2", `--window-size=1200,${H + 80}`, `--screenshot=${shot}`, pathToFileURL(file).href]);
  if (!existsSync(shot)) throw new Error(`${line}: no picture`);
  await sharp(shot).extract({ left: 0, top: 0, width: 2400, height: H * 2 }).png().toFile(png);
  facts[line] = read("shown"); console.log(png, `2400x${H * 2}`);
}
writeFileSync(join(work, "x"), ""); writeFileSync(process.argv[2].replace(/\.json$/, "-shown.json"), JSON.stringify(facts));
