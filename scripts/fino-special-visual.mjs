// Isolated visual acceptance: no Next dev server, env file, Supabase, real identity, or external network.
// Run from this worktree: node scripts/run-ts.mjs scripts/fino-special-visual.mjs
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { freemem, tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { chromium } from "playwright";
import ts from "typescript";
import { SPECIAL_EDITION } from "../src/lib/fino/special-dialogue.ts";

if (freemem() < 3000 * 1048576) {
  console.log("BLOCKED: fewer than 3,000 MiB free; no browser started.");
  process.exit(5);
}
const root = process.cwd();
const output = process.env.PHOENIX_FINO_VISUAL_OUTPUT || join(tmpdir(), `fino-visual-${Date.now()}`);
mkdirSync(output, { recursive: true });
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const base = { today, person: { key: "synthetic-fino-visual", call: { en: "Fixture", ar: "تجربة" }, female: true }, questions: [], guides: [], about: [], products: [], finds: false, saved: [], people: [], pages: [], news: { show: false, title: { en: "", ar: "" }, count: { en: "", ar: "" }, lines: [] }, birthday: false, newYear: null, keeps: true, reads: false };
const fixture = (mode) => ({ ...base, ...(mode === "standard" ? {} : { special: mode === "hide" ? { ...SPECIAL_EDITION, opening: [{ ...SPECIAL_EDITION.rare.find(s => s.animation === "hide"), id: "fixture-hide" }] } : SPECIAL_EDITION }) });
const html = (mode, rtl) => `<!DOCTYPE html><html dir="${rtl ? "rtl" : "ltr"}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;background:#f1f0eb;font-family:system-ui}aside{position:fixed;inset-block:0;inset-inline-start:0;width:min(240px,19vw);background:#242424;color:#fff;padding:16px;box-sizing:border-box}main{margin-inline-start:24%;padding:24px}h1{margin:0 0 12px}input{padding:6px;width:80%}</style><aside>PHOENIX<br>Navigation fixture</aside><main><h1>Isolated Fino visual fixture</h1><input placeholder="Work field"><p>No real employee or company records.</p></main><div id="fixture"></div><script type="module">
import { startFino } from '/src/components/fino/fino-engine.js';
import { FINO_FRAME, FINO_STYLE } from '/src/components/fino/fino-look.ts';
const start = await fetch('/fixture.json?mode=${mode}', {cache:'no-store'}).then(r=>r.json());
const host = document.getElementById('fixture');
const root = host.attachShadow({mode:'open'});const sheet = new CSSStyleSheet();sheet.replaceSync(FINO_STYLE);root.adoptedStyleSheets=[sheet];root.innerHTML=FINO_FRAME;
if (!localStorage.getItem('fino.v1.'+start.person.key)) localStorage.setItem('fino.v1.'+start.person.key,JSON.stringify({d:start.today,said:['hello']}));
const api = Object.fromEntries(['answer','ask','mean','missed','rate','save','seen','read'].map(k=>[k,async()=>({})]));
window.bird = startFino({root,start,api,art:'/fino/art',go:()=>{}});
</script></html>`;
const modules = new Map();
const server = createServer((req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const url = new URL(req.url, "http://localhost"), path = url.pathname;
  try {
    if (path === "/") { res.setHeader("Content-Type", "text/html; charset=utf-8"); res.end(html(["hide", "standard"].includes(url.searchParams.get("mode")) ? url.searchParams.get("mode") : "special", url.searchParams.get("rtl") === "1")); return; }
    if (path === "/fixture.json") { res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(fixture(url.searchParams.get("mode")))); return; }
    if (path.startsWith("/fino/art/")) {
      const art = resolve(root, "public", path.slice(1));
      assert.ok(art.startsWith(join(root, "public", "fino", "art") + sep));
      res.setHeader("Content-Type", "image/webp"); res.end(readFileSync(art)); return;
    }
    if (!path.startsWith("/src/lib/") && !path.startsWith("/src/components/fino/")) { res.writeHead(404).end(); return; }
    const bare = resolve(root, path.slice(1));
    assert.ok(bare.startsWith(join(root, "src") + sep));
    // Never expose the special catalog through the module server.
    if (/special-(?:dialogue|server|access)/.test(bare)) { res.writeHead(403).end(); return; }
    const source = [bare, `${bare}.ts`, `${bare}.js`, join(bare, "index.ts")].find(p => existsSync(p) && statSync(p).isFile());
    if (!source) { res.writeHead(404).end(); return; }
    if (!modules.has(source)) modules.set(source, ts.transpileModule(readFileSync(source, "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText.replace(/(["'])@\//g, "$1/src/"));
    res.setHeader("Content-Type", "text/javascript; charset=utf-8"); res.end(modules.get(source));
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
let lowMemory = false;
const watchdog = setInterval(() => {
  if (browser && freemem() < 1900 * 1048576 && !lowMemory) {
    lowMemory = true;
    console.log("BLOCKED: available memory fell below 1,900 MiB; closing this test's browser.");
    void browser.close();
  }
}, 1000);
try {
  const choices = [chromium.executablePath(), "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"];
  const executablePath = choices.find(existsSync);
  assert.ok(executablePath, "No Chromium executable installed");
  browser = await chromium.launch({ executablePath, headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  for (const [label, width, height, mode, rtl] of [["desktop", 1280, 800, "special", false], ["compact-rtl", 375, 812, "hide", true], ["ordinary", 820, 720, "standard", false]]) {
    const context = await browser.newContext({ viewport: { width, height } });
    await context.route("**/*", route => route.request().url().startsWith(origin + "/") ? route.continue() : route.abort());
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(`${origin}/?mode=${mode}&rtl=${rtl ? 1 : 0}`);
    await page.bringToFront();
    await page.waitForFunction(() => Boolean(window.bird));
    if (mode !== "standard") {
      await page.waitForFunction(() => document.getElementById("fixture").shadowRoot.querySelector("#hi").classList.contains("on"), undefined, { timeout: 18000 });
      await page.screenshot({ path: join(output, `${label}-intro.png`) });
      if (mode === "hide") {
        await page.waitForFunction(() => {
          const bird = document.getElementById("fixture").shadowRoot.querySelector("#bird");
          const edge = document.querySelector("aside").getBoundingClientRect().left;
          return Boolean(bird.style.clipPath) && bird.offsetLeft + bird.offsetWidth / 2 + parseFloat(bird.style.getPropertyValue("--gx") || "0") >= edge;
        }, undefined, { timeout: 18000 });
        await page.screenshot({ path: join(output, `${label}-sidebar.png`) });
        // An outside click cancels the scene before opening normal assistance.
        await page.locator("main h1").click();
      }
    }
    await page.locator("#fixture #bird").click();
    await page.locator("#fixture #box").waitFor({ state: "visible" });
    await page.waitForTimeout(400);
    const mute = page.locator("[data-special-mute]");
    assert.equal(await mute.count(), mode === "standard" ? 0 : 1);
    if (mode !== "standard") {
      await page.screenshot({ path: join(output, `${label}-assistant.png`) });
      await mute.click();
      assert.match(await mute.innerText(), /Unmute/);
      await page.reload(); await page.waitForFunction(() => Boolean(window.bird));
      await page.locator("#fixture #bird").click();
      assert.match(await mute.innerText(), /Unmute/);
      await page.evaluate(() => window.bird.disableSpecial());
      assert.equal(await mute.count(), 0);
      assert.equal(await page.locator("[data-fino-special-caption]").count(), 0);
    }
    assert.deepEqual(errors, []);
    console.log(`PASS visual ${label}: ${width}×${height}, assistant opens; special controls ${mode === "standard" ? "absent" : "mute/reload/disable verified"}`);
    await context.close();
  }
  console.log(`Screenshots: ${output}`);
} finally {
  clearInterval(watchdog);
  await browser?.close();
  await new Promise(r => server.close(r));
}
