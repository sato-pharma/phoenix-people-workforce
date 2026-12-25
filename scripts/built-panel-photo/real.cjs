// Renders the BUILT rep identity panel with the app's own stylesheet into the still copies of the page.
const fs = require("fs"), path = require("path");
const W = "F:/Phoenix Workforce/_wt-banner-ember", P = W + "/node_modules/.pnpm/";
const pick = (re) => { const d = fs.readdirSync(P).filter((x) => re.test(x)).sort().pop(); if (!d) throw new Error("no " + re); return P + d + "/node_modules/"; };
(async () => {
  const entry = `
import * as React from "react"; import { renderToStaticMarkup } from "react-dom/server";
import { RepIdentityPanel } from "@/components/employee-portal/rep-identity-panel";
const shell = (o) => ({ employee: { line: "Anti Infective", manager: "Dina Hamdy", ...o }, hrContract: { hireDate: "2026-09-05" } });
const co = { rank: 8, outOf: 111 }, li = { rank: 3, outOf: 38, lineName: "Anti Infective" };
const st = (company, line) => ({ company, line, windowLabel: "Jul \\u2013 Nov 2026" });
const opt = [{ value: "2026-12", label: "December 2026" }, { value: "2026-11", label: "November 2026" }], sep = [{ value: "2026-09", label: "September 2026" }];
const R = (s, sh, o = opt) => renderToStaticMarkup(<RepIdentityPanel kpiMonth={o[0].value} kpiMonthOptions={o} shell={shell(sh)} standing={s} />);
module.exports = { both: R(st(co, li)), two: R(st({ rank: 15, outOf: 111 }, li), { manager: "Mohamed AbdelRahman" }, sep), line: R(st(null, li)), comp: R(st(co, null)), none: R(null), nonelong: R(null, { manager: "Mohamed AbdelRahman" }, sep) };`;
  const req = require("module").createRequire(W + "/package.json");
  const swc = req("next/dist/build/swc"); await swc.loadBindings();
  const code = (src, tsx) => swc.transformSync(src, { jsc: { parser: { syntax: "typescript", tsx }, transform: { react: { runtime: "automatic" } }, target: "es2022" }, module: { type: "commonjs" } }).code;
  const cache = {};
  const file = (id, from) => { for (const base of id.startsWith("@/") ? [W + "/" + id.slice(2), W + "/src/" + id.slice(2)] : [path.resolve(path.dirname(from), id)]) for (const e of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) { const f = base + e; if (fs.existsSync(f) && fs.statSync(f).isFile()) return f; } throw new Error("cannot find " + id + " from " + from); };
  const load = (id, from) => {
    if (id === "next/navigation") return { useRouter: () => ({ push() {} }) };
    if (id.endsWith("/landing-later")) id = "@/components/employee-portal/rep-rank-share";
    if (!id.startsWith("@/") && !id.startsWith(".")) return req(id);
    const f = file(id, from); if (cache[f]) return cache[f].exports; const m = (cache[f] = { exports: {} });
    new Function("module", "exports", "require", code(fs.readFileSync(f, "utf8"), f.endsWith("x")))(m, m.exports, (x) => load(x, f)); return m.exports;
  };
  const m = { exports: {} }; new Function("module", "exports", "require", code(entry, true))(m, m.exports, (x) => load(x, W + "/x.tsx"));
  fs.writeFileSync("built.json", JSON.stringify(m.exports));
  if (process.argv[2] !== "nocss") {
    const at = req.resolve("@tailwindcss/postcss"), tw = req("@tailwindcss/postcss"), postcss = require("module").createRequire(fs.realpathSync(at))("postcss");
    const css = await postcss([tw({ base: W, optimize: false })]).process(fs.readFileSync(W + "/app/globals.css", "utf8"), { from: W + "/app/globals.css" });
    fs.writeFileSync("built.css", css.css.split('url("/fonts/').join('url("' + W + "/public/fonts/"));
  }
  console.log(Object.fromEntries(Object.entries(m.exports).map(([k, v]) => [k, v.length])), fs.statSync("built.css").size);
})().catch((e) => { console.error(e); process.exit(1); });
