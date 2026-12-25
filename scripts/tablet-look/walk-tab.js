// Put into every page by proxy3.cjs. Refuses writes in the page, then walks the queue in localStorage by itself.
(function () {
  if (window.__blocked) return;
  const real = window.fetch.bind(window);
  window.__blocked = [];
  window.__ce = [];
  try { window.__long = JSON.parse(localStorage.__long || "{}"); } catch (e) {}
  window.fetch = function (i, o) {
    const m = String((o && o.method) || (i && i.method) || "GET").toUpperCase();
    if (m !== "GET" && m !== "HEAD" && !/\/api\/marketing-requests\/roi-tracker(\?|$)/.test(String((i && i.url) || i))) {
      window.__blocked.push(m + " " + String((i && i.url) || i).slice(0, 90));
      return Promise.resolve(new Response(JSON.stringify({ error: "Nothing was saved: this is a look-only visit." }), { status: 403, headers: { "content-type": "application/json" } }));
    }
    // Counted until the answer's last byte: a streamed page sends its lists after its title.
    const watch = !/__nap|__log|healthz|hmr/.test(String((i && i.url) || i));
    const tag = { u: String((i && i.url) || i).slice(0, 120), t: performance.now() }; if (watch) (window.__air ||= new Set()).add(tag);
    const landed = () => { if (watch) window.__air.delete(tag); };
    return real(i, o).then((r) => { try { r.clone().arrayBuffer().then(landed, landed); } catch (e) { landed(); } return r; }, (e) => { landed(); throw e; });
  };
  navigator.sendBeacon = function (u) {
    window.__blocked.push("BEACON " + u);
    return true;
  };
  const say = (o) => real("/__log", { method: "POST", body: JSON.stringify(o) }).catch(() => {});
  const put0 = () => {};
  if (localStorage.__auto !== "1" || window.top === window) return;
  // The test app restarts itself often, and its live-reload line would reload this page each time. It is left unanswered.
  const WS = window.WebSocket;
  const drop = (d) => typeof d === "string" && /reloadPage|serverComponentChanges|middlewareChanges|"sync"|"built"|"building"|devPagesManifest|serverOnlyChanges/.test(d.slice(0, 400));
  window.WebSocket = function (u, pr) {
    const s = pr === undefined ? new WS(u) : new WS(u, pr);
    if (/hmr/.test(String(u))) {
      const add = s.addEventListener.bind(s);
      s.addEventListener = (t, h, o) => add(t, t === "message" ? (e) => { if (!drop(e.data)) h.call(s, e); } : t === "close" || t === "error" ? () => {} : h, o);
      Object.defineProperty(s, "onmessage", { set: (h) => add("message", (e) => { if (h && !drop(e.data)) h.call(s, e); }) });
      Object.defineProperty(s, "onclose", { set: () => {} });
      Object.defineProperty(s, "onerror", { set: () => {} });
    }
    return s;
  };
  Object.assign(window.WebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
  const oe = console.error;
  console.error = function () {
    try {
      const s = [...arguments].map((x) => (x && x.message) || String(x)).join(" ");
      if (!/hmr|WebSocket|report-only|__walk|look-only|needs_you_source/i.test(s)) window.__ce.push(s.slice(0, 260));
    } catch (e) {}
    oe.apply(console, arguments);
  };
  window.addEventListener("error", (e) => window.__ce.push("ERR " + String(e.message).slice(0, 200)));
  window.addEventListener("unhandledrejection", (e) => window.__ce.push("REJ " + String((e.reason && e.reason.message) || e.reason).slice(0, 200)));
  window.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 0);
  // A hidden page's timers are slowed; a request's answer is not.
  const nap = async (ms) => {
    const t = performance.now();
    while (performance.now() - t < ms) await real("/__nap?" + Math.random(), { cache: "no-store" }).then((r) => r.text()).catch(() => new Promise((r) => setTimeout(r, 1000)));
  };
  const awake = () => {
    const m = document.querySelector("main");
    return !!m && Object.keys(m).some((k) => k.startsWith("__react"));
  };
  const here = () => location.pathname + location.search;
  const healthy = async () => {
    for (let i = 0; i < 100; i++) {
      if (await real("/api/healthz", { cache: "no-store" }).then((r) => r.ok).catch(() => false)) return true;
      await nap(3000);
    }
    return false;
  };
  const queue = () => JSON.parse(localStorage.__q || "[]");
  const record = (o) => {
    say({ at: new Date().toISOString(), who: localStorage.__who || "", vw: innerWidth, ...o });
    localStorage.__cur = "";
    localStorage.__tries = "0";
    localStorage.__slow = "0";
  };
  const settled = async (max) => {
    const t0 = performance.now();
    const still = () => {
      const m = document.querySelector("main");
      const x = (m && m.innerText) || "";
      return !m || (x.length < 420 && performance.now() - t0 < 120000) || !!m.querySelector("[class*=animate-pulse],[class*=animate-spin]") || /(^|\n)\s*(Loading|Reading|Opening (the|your)|Checking|Counting|Preparing)\b[^\n]{0,40}(…|\.\.\.|\n|$)/i.test(x) && performance.now() - t0 < max * 0.7;
    };
    while (performance.now() - t0 < max && still()) await nap(600);
    // Then wait until nothing is on its way and the page's text and tables stop growing.
    for (let i = 0, same = 0, last = -1; i < 60 && same < 4; i++) {
      const m = document.querySelector("main");
      const n = ((m && m.innerText) || "").length + 100000 * document.querySelectorAll("main table").length;
      same = n === last && !([...(window.__air || [])].some((x) => performance.now() - x.t < 9000 || !/healthz/.test(x.u) && performance.now() - x.t < 26000 && !(window.__long ||= {})[x.u.split("?")[0]]) && i < 45) && !document.querySelector("body > div[hidden][id^='S:'], main template[id^='B:']") ? same + 1 : 0;
      last = n;
      await nap(600);
    }
    for (const x of window.__air || []) if (performance.now() - x.t > 25000) { (window.__long ||= {})[x.u.split("?")[0]] = 1; try { localStorage.__long = JSON.stringify({ ...JSON.parse(localStorage.__long || "{}"), ...window.__long }); } catch (e) {} }
    return Math.round((performance.now() - t0) / 1000);
  };
  const vis = (e) => e.offsetWidth > 0 && (!e.checkVisibility || e.checkVisibility({ checkVisibilityCSS: true }));
  // How wide each column must be (in the table's own layout pixels) to hold its longest word or unbroken label.
  const needs = (t) => {
    const z = t.offsetWidth ? t.getBoundingClientRect().width / t.offsetWidth : 1;
    const rg = document.createRange();
    const out = [];
    for (const row of [...t.rows].slice(0, 60)) {
      let i = 0;
      for (const c of row.cells) {
        const span = c.colSpan || 1;
        if (span === 1 && vis(c)) {
          const tw = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
          for (let n; (n = tw.nextNode()); ) {
            const e = n.parentElement;
            if (!n.data.trim() || !e || e.closest("svg,.sr-only,select,textarea") || !vis(e)) continue;
            let pad = 0;
            for (let x = e; x; x = x.parentElement) {
              const s = getComputedStyle(x);
              pad += (parseFloat(s.paddingLeft) || 0) + (parseFloat(s.paddingRight) || 0) + (parseFloat(s.borderLeftWidth) || 0) + (parseFloat(s.borderRightWidth) || 0);
              if (x === c) break;
            }
            const nowrap = /nowrap|pre$/.test(getComputedStyle(e).whiteSpace);
            const parts = nowrap ? [[0, n.data.length, n.data.trim()]] : [...n.data.matchAll(/[^ \t\n\r\-]+-?/g)].map((m) => [m.index, m.index + m[0].length, m[0]]);
            for (const [a, b, word] of parts) {
              rg.setStart(n, a);
              rg.setEnd(n, b);
              const wide = [...rg.getClientRects()].reduce((s, q) => s + q.width, 0) / z + pad;
              if (!out[i] || wide > out[i][0]) out[i] = [Math.ceil(wide), word.slice(0, 24), c.tagName === "TH" ? "h" : "d"];
            }
          }
        }
        i += span;
      }
    }
    return [...out].map((x) => x || [0]);
  };
  const words = () => {
    const main = document.querySelector("main") || document.body;
    const tables = new Map(), rest = new Map();
    const rg = document.createRange();
    const tw = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    let tokens = 0;
    for (let n; (n = tw.nextNode()); ) {
      const e = n.parentElement;
      if (!n.data.trim() || !e || e.closest("svg,script,style,select,textarea,.sr-only,[aria-hidden=true]") || !vis(e)) continue;
      const cell = e.closest("td,th");
      const size = parseFloat(getComputedStyle(e).fontSize) || 12;
      for (const m of n.data.matchAll(/\p{L}{3,}|\d[\d,.]*\d/gu)) {
        tokens++;
        rg.setStart(n, m.index);
        rg.setEnd(n, m.index + m[0].length);
        const r = [...rg.getClientRects()].filter((q) => q.width > 0.5);
        if (r.length < 2 || Math.max(...r.map((q) => q.top)) - Math.min(...r.map((q) => q.top)) < size * 0.5) continue;
        const lines = new Set(r.map((q) => Math.round(q.top / (size * 0.5)))).size;
        if (cell) {
          const t = cell.closest("table");
          const i = [...cell.parentElement.children].slice(0, [...cell.parentElement.children].indexOf(cell)).reduce((s, c) => s + (c.colSpan || 1), 0);
          const heads = t.tHead ? [...t.tHead.rows].at(-1).cells : [];
          const key = i + "|" + ((heads[i] && heads[i].innerText) || "").replace(/\s+/g, " ").slice(0, 26) + "|" + cell.offsetWidth;
          const T = tables.get(t) || { cols: {} };
          const o = (T.cols[key] ||= { n: 0, w: [] });
          o.n++;
          if (o.w.length < 5 && !o.w.some((x) => x.startsWith(m[0] + " "))) o.w.push(m[0] + " x" + lines + (cell.tagName === "TH" ? " head" : "") + (e.closest("button,a") ? " button" : ""));
          tables.set(t, T);
        } else {
          const k = m[0] + " x" + lines + " in " + e.tagName.toLowerCase() + "." + String(e.className).slice(0, 34) + "@" + e.offsetWidth;
          rest.set(k, (rest.get(k) || 0) + 1);
        }
      }
    }
    const list = [...main.querySelectorAll("table")].filter(vis);
    const out = [];
    list.forEach((t, i) => {
      const box = t.getBoundingClientRect();
      const spill = {};
      for (const c of t.querySelectorAll("td,th")) {
        if (!vis(c) || c.scrollWidth <= c.clientWidth + 2) continue;
        const cs = getComputedStyle(c);
        if (cs.overflowX !== "visible") continue;
        const k = (c.innerText || "").replace(/\s+/g, " ").slice(0, 30) + " " + c.scrollWidth + "/" + c.clientWidth;
        if (Object.keys(spill).length < 5) spill[k] = 1;
      }
      const T = tables.get(t);
      if (T || Object.keys(spill).length) out.push({ i, w: t.offsetWidth, rows: t.rows.length, past: Math.round(box.right - innerWidth), heads: t.tHead ? [...[...t.tHead.rows].at(-1).cells].map((c) => c.innerText.replace(/\s+/g, " ").slice(0, 22) + "@" + c.offsetWidth) : [], cols: T ? T.cols : {}, spill: Object.keys(spill), needs: needs(t) });
    });
    return { tables: list.length, tokens, bad: out, rest: [...rest].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => k + " #" + n) };
  };

  const SIZES = ["1","1.5","2","2.5","3","3.5","4","5","6","7","8","9","10","11","12","14","16"];
  const pair = SIZES.map((s) => ".h-" + s.replace(".", "\\.") + ".w-" + s.replace(".", "\\."));
  const RULE = ":where(.flex, .inline-flex) > :where(div, span, i, button, a):where(" + pair.join(",") + "){flex-shrink:0}";
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(RULE);
  const zoomOf = (e) => (e.offsetWidth ? e.getBoundingClientRect().width / e.offsetWidth : 1);
  const squashed = () => {
    const o = {};
    let n = 0;
    for (const e of document.querySelectorAll("main :is(div,span,i,button,a)[class*='h-'][class*='w-']")) {
      const m = String(e.className).match(/(?:^|\s)h-(\d+(?:\.5)?)(?=\s)/), k = String(e.className).match(/(?:^|\s)w-(\d+(?:\.5)?)(?=\s|$)/);
      if (!m || !k || m[1] !== k[1] || !e.checkVisibility()) continue;
      const cs = getComputedStyle(e);
      if (cs.position === "absolute" || cs.position === "fixed" || cs.display === "inline") continue;
      const want = Number(m[1]) * 4, got = parseFloat(cs.width);
      if (got < want * 0.9 && /flex/.test(getComputedStyle(e.parentElement).display)) { n++; o[e.tagName.toLowerCase() + " " + got.toFixed(0) + "/" + want + " by " + (e.parentElement.innerText || "").replace(/\s+/g, " ").slice(0, 30)] = 1; }
    }
    return { n, l: Object.keys(o).slice(0, 6) };
  };
  const cutText = () => {
    const main = document.body;
    const tw = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
    const rg = document.createRange();
    const o = {};
    let n = 0;
    for (let x; (x = tw.nextNode()); ) {
      const e = x.parentElement;
      if (!x.data.trim() || !e || e.closest("svg,script,style,select,textarea,.sr-only,[aria-hidden=true]") || !vis(e)) continue;
      rg.selectNodeContents(x);
      const r = rg.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      let why = "";
      for (let a = e; a && a !== document.documentElement; a = a.parentElement) {
        const s = getComputedStyle(a);
        if (/auto|scroll/.test(s.overflowX) && a.scrollWidth > a.clientWidth + 2) { why = ""; break; }
        if (/hidden|clip/.test(s.overflowX)) {
          const b = a.getBoundingClientRect();
          if (r.right > b.right + 2 || r.left < b.left - 2) { why = "cut"; break; }
        }
      }
      if (!why && r.right > innerWidth + 2 && !e.closest("[class*='overflow-x-auto'],[class*='overflow-auto']")) why = "past";
      if (why) { n++; const k = why + ": " + x.data.trim().slice(0, 34) + " in " + String(e.className).slice(0, 30); o[k] = (o[k] || 0) + 1; }
    }
    return { n, l: Object.entries(o).slice(0, 8).map(([k, v]) => k + " #" + v) };
  };
  // A tag, a button or a figure drawn over the words of its neighbour in the same row.
  const over = () => {
    const o = {};
    let n = 0;
    for (const row of [...document.querySelectorAll("main tr, main li, main article > div, main [class*='justify-between'], main [class*='items-end']")].slice(0, 900)) {
      const kids = [...row.children].filter(vis);
      if (kids.length < 2 || kids.length > 32) continue;
      const box = kids.map((k) => {
        const r = [];
        const tw = document.createTreeWalker(k, NodeFilter.SHOW_TEXT);
        const rg = document.createRange();
        for (let x, c = 0; (x = tw.nextNode()) && c < 30; c++) {
          if (!x.data.trim() || x.parentElement.closest(".sr-only,[aria-hidden=true]") || !vis(x.parentElement) || /absolute|fixed|sticky/.test(getComputedStyle(x.parentElement).position)) continue;
          rg.selectNodeContents(x);
          for (const q of rg.getClientRects()) if (q.width > 3) r.push([q, x.data.trim().slice(0, 18)]);
        }
        return r;
      });
      for (let i = 0; i + 1 < box.length; i++) {
        const hit = box[i].find(([a]) => box[i + 1].some(([b]) => a.right > b.left + (/items-end/.test(row.className) ? -1 : 3) && a.left < b.right - 3 && a.bottom > b.top + 3 && a.top < b.bottom - 3));
        if (hit) { n++; o[hit[1] + " over " + (box[i + 1][0] || [0, ""])[1]] = 1; }
      }
    }
    return { n, l: Object.keys(o).slice(0, 6) };
  };
  const tiny = () => {
    const o = {}; let n = 0;
    for (const e of document.querySelectorAll("button, [role=button], [role=tab], select, input:not([type=hidden]):not([type=checkbox]):not([type=radio])")) {
      if (!vis(e) || e.closest("nextjs-portal,.sr-only,[aria-hidden=true]") || e.disabled) continue;
      const r = e.getBoundingClientRect();
      if (r.height >= 31.5 || r.height < 3 || r.width < 3) continue;
      n++; const k = Math.round(r.width) + "x" + Math.round(r.height) + " " + e.tagName.toLowerCase() + " " + ((e.innerText || e.getAttribute("aria-label") || e.placeholder || "").replace(/\s+/g, " ").trim().slice(0, 26));
      o[k] = (o[k] || 0) + 1;
    }
    return { n, l: Object.keys(o).slice(0, 7) };
  };
  const sideways = () => [...document.querySelectorAll("main, main *")].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 3 && e.clientWidth > 40 && vis(e)).slice(0, 5).map((e) => e.scrollWidth + "/" + e.clientWidth + " " + String(e.className).slice(0, 50));
  const WIDE = [768, 800, 1024, 1280];
  const size = async (v) => {
    const f = window.frameElement;
    if (!f || innerWidth === v) return;
    f.style.width = v + "px";
    f.style.height = (v < 1000 ? 1180 : 780) + "px";
    await nap(900);
  };
  const one = () => {
    const w = words();
    const main = document.querySelector("main");
    return { vw: innerWidth, mw: main ? Math.round(main.getBoundingClientRect().width) : 0, scale: main ? getComputedStyle(main).zoom : "", tables: w.tables, tokens: w.tokens,
      bad: w.bad.map((t) => ({ w: t.w, rows: t.rows, heads: t.heads, cols: t.cols, spill: t.spill })), rest: w.rest,
      tiny: tiny(), sq: squashed(), cut: cutText(), over: over(), page: document.documentElement.scrollWidth - document.documentElement.clientWidth, side: sideways() };
  };
  const both = async () => {
    const at = [];
    for (const v of WIDE) { await size(v); at.push(one()); }
    await size(800);
    return { at };
  };
  const NO = /delete|remove|save|send|approve|reject|return|publish|export|download|upload$|run\b|sync|refresh|generate|start|lock|close|reopen|reset|apply|submit|add\b|new\b|create|edit|print|copy|share|sign|merge|archive|restore|confirm|cancel|clear|next|previous|today|zoom/i;
  const name = (b) => (b.innerText || "").replace(/\s+/g, " ").trim();
  // Tabs drawn as plain buttons: one strip, one of them lit and the others alike.
  const strips = () => {
    const out = [];
    for (const p of document.querySelectorAll("main :is(div,nav,ul,section)")) {
      const bs = [...p.children].map((c) => (c.tagName === "BUTTON" ? c : c.children.length === 1 && c.firstElementChild.tagName === "BUTTON" ? c.firstElementChild : null)).filter((b) => b && vis(b) && !b.disabled);
      if (bs.length < 2 || bs.length > 16) continue;
      const aria = bs.filter((b) => /true|page/.test(b.getAttribute("aria-selected") || b.getAttribute("aria-current") || b.getAttribute("aria-pressed") || ""));
      let on = aria.length === 1 ? aria[0] : null;
      if (!on && bs.length > 2) {
        const c = bs.map((b) => { const s = getComputedStyle(b); return s.backgroundColor + s.color + s.borderBottomColor; });
        const solo = bs.filter((b, i) => c.filter((x) => x === c[i]).length === 1);
        if (solo.length === 1 && new Set(c).size === 2) on = solo[0];
      }
      if (!on) continue;
      const rest = bs.filter((b) => b !== on && name(b).length > 1 && name(b).length < 48 && !NO.test(name(b)));
      if (rest.length) out.push(rest.map(name));
    }
    return out;
  };
  const press = (label) => [...document.querySelectorAll("main button, main [role=tab]")].filter((b) => vis(b) && !b.disabled && name(b) === label)[0];
  const dressed = () => !/^\s*\"?Times/i.test(getComputedStyle(document.body).fontFamily) && (!document.querySelector("main") || getComputedStyle(document.querySelector("main")).display !== "inline") && document.styleSheets.length > 0 && !!document.querySelector("main");
  async function measureHere(p) {
    for (let i = 0; i < 12 && !dressed(); i++) await nap(1000);
    if (!dressed()) {
      const n = Number(localStorage.__bare || 0) + 1;
      localStorage.__bare = String(n);
      if (n < 25) { await nap(8000); await healthy(); location.reload(); return new Promise(() => {}); }
    }
    localStorage.__bare = "0";
    const wait = await settled(220000);
    const mt = ((document.querySelector("main") || {}).innerText || "").replace(/\s+/g, " ");
    const broken = /workspace unavailable|could not render|something went wrong|SALES ERROR|This page hit|try again to reload|stopped unexpectedly|failed to load|could not be (read|loaded)/i.test(mt.slice(0, 500)) || /^Loading/i.test(mt);
    if (broken) {
      const n = Number(localStorage.__err || 0) + 1;
      localStorage.__err = String(n);
      if (n < 4) { await nap(5000); await healthy(); location.reload(); return new Promise(() => {}); }
    }
    localStorage.__err = "0";

    const first = await both();
    const tabs = [];
    const at = location.pathname;
    const seenTabs = () => { const x = JSON.parse(localStorage.__tabs || "{}"); return x.p === p ? x.l : []; };
    say({ at: new Date().toISOString(), who: localStorage.__who || "", part: true, q: p, landed: here(), ...first });
    const tried = new Set(seenTabs());
    const go = async (path, label) => {
      const b = press(label);
      if (!b || location.pathname !== at) return false;
      b.click();
      await nap(700);
      await settled(25000);
      if (location.pathname !== at) return false;
      const g = await both();
      tabs.push(path + label);
      say({ at: new Date().toISOString(), who: localStorage.__who || "", part: true, q: p + " [" + (path + label).slice(0, 70) + "]", landed: here(), ...g });
      tried.add(label);
      localStorage.__tabs = JSON.stringify({ p, l: [...tried] });
      return true;
    };
    const list = () => [...[...document.querySelectorAll("main [role=tab]")].filter((t) => vis(t) && !t.disabled && t.getAttribute("aria-selected") !== "true").map(name).filter((x) => x && !NO.test(x)).slice(0, 14).map((x) => [x]), ...strips().map((s) => s.slice(0, s.length > 10 ? 3 : 10))];
    const base = new Set();
    const top = list().flat().filter((x) => !base.has(x) && base.add(x));
    for (const label of top.slice(0, 22)) {
      if (tried.has(label)) continue;
      const here0 = new Set(list().flat());
      if (!(await go("", label))) { if (location.pathname !== at) break; continue; }
      const inner = list().flat().filter((x, i, a) => !base.has(x) && !here0.has(x) && !tried.has(x) && a.indexOf(x) === i).slice(0, 8);
      for (const x of inner) if (!(await go(label + " > ", x)) && location.pathname !== at) break;
      if (tabs.length > 34) break;
    }
    const links = [...new Set([...document.querySelectorAll("main a[href]")].map((a) => new URL(a.href)).filter((u) => u.pathname === location.pathname && /[?&](tab|view|section|mode)=/.test(u.search)).map((u) => u.pathname + u.search))].slice(0, 12);
    record({ q: p, title: document.title.replace(" · Phoenix Workforce", ""), broken, s: broken ? mt.slice(0, 300) : undefined, len: mt.length, landed: here(), wait, tabs, links, refused: window.__blocked.slice(0, 6), errs: window.__ce.slice(0, 4) });
  }
  async function run() {
    for (let i = 0; i < 40 && !awake(); i++) await nap(1000);
    for (;;) {
      if (localStorage.__auto !== "1") return;
      let p = localStorage.__cur || "";
      if (!p) {
        const q = queue();
        if (!q.length) return void say({ done: true, at: new Date().toISOString() });
        p = q.shift();
        localStorage.__q = JSON.stringify(q);
        localStorage.__cur = p;
        localStorage.__tries = "0";
      }
      window.__ce.length = 0;
      if (here() === p || (location.pathname === p.split("?")[0] && Number(localStorage.__tries || 0) > 0 && !p.includes("?"))) {
        await measureHere(p);
        continue;
      }
      const tries = Number(localStorage.__tries || 0);
      localStorage.__tries = String(tries + 1);
      await healthy();
      if (tries >= 1 && localStorage.__assigned === p) {
        record({ q: p, landed: here(), title: document.title });
        localStorage.__assigned = "";
        continue;
      }
      if (tries >= 1 || !awake() || !window.next || !window.next.router) {
        localStorage.__assigned = p;
        location.assign(p);
        return;
      }
      window.next.router.push(p);
      const t = performance.now();
      while (performance.now() - t < 90000 && here() !== p && (p.includes("?") || location.pathname !== p)) await nap(400);
      await nap(1500);
    }
  }
  const start = () => run().catch((e) => say({ crash: String((e && e.stack) || e).slice(0, 400), cur: localStorage.__cur }));
  setTimeout(() => {
    if (document.readyState !== "loading") return;
    const n = Number(localStorage.__slow || 0) + 1;
    localStorage.__slow = String(n);
    if (n < 2) return void location.reload();
    say({ q: localStorage.__cur, gaveup: true, at: new Date().toISOString() });
    localStorage.__slow = "0";
    const q = queue();
    localStorage.__cur = q.shift() || "";
    localStorage.__q = JSON.stringify(q);
    localStorage.__tries = "0";
    location.assign(localStorage.__cur || "/employee-portals");
  }, 300000);
  let began = false;
  const once = () => { if (!began) { began = true; start(); } };
  if (document.readyState === "complete") once();
  else { window.addEventListener("load", once); setTimeout(once, 25000); }
})();
;window.__look = async function (ms) {
  var t0 = Date.now(), q = 0;
  while (Date.now() - t0 < (ms || 20000)) {
    var m = document.querySelector('main');
    var busy = !m || m.querySelector('.animate-pulse, [aria-busy=true], .animate-spin') || /Loading|Reading your/.test(m.innerText || '');
    q = busy ? 0 : q + 1; if (q >= 4) break;
    await new Promise(function (r) { setTimeout(r, 500); });
  }
  var cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  var px = function (c) { cv.clearRect(0, 0, 1, 1); cv.fillStyle = '#000'; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); var d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  var L = function (c) { var f = function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  var ground = function (e) { var under = []; for (var n = e; n; n = n.parentElement) { var s = getComputedStyle(n); if (s.backgroundImage !== 'none' && !/^linear-gradient\(rgba?\(0, 0, 0, 0/.test(s.backgroundImage)) { var g = /rgba?\([^)]*\)|#[0-9a-f]{6}/i.exec(s.backgroundImage); if (!g) return null; var gp = px(g[0]); if (gp[3] > 0.9) { under.push(gp); break; } } var c = px(s.backgroundColor); if (c[3] > 0) under.push(c); if (c[3] > 0.98) break; } var out = [255, 255, 255]; for (var i = under.length - 1; i >= 0; i--) { var u = under[i]; out = [0, 1, 2].map(function (k) { return u[k] * u[3] + out[k] * (1 - u[3]); }); } return out; };
  var bad = {}, w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), t;
  while ((t = w.nextNode())) {
    var s = t.data.trim(); if (s.length < 2) continue; var e = t.parentElement; if (!e || e.closest('script,style,nextjs-portal,[aria-hidden=true],svg')) continue;
    var r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue; var cs = getComputedStyle(e); if (cs.visibility === 'hidden' || e.closest('[disabled],[aria-disabled=true]')) continue;
    var g = ground(e); if (!g) continue; var ink = px(cs.color); if (ink[3] < 0.98) ink = [0, 1, 2].map(function (k) { return ink[k] * ink[3] + g[k] * (1 - ink[3]); });
    var a = L(ink), b = L(g), k = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (k < 3.2) { var key = cs.color + ' on ' + g.map(Math.round).join(',') + ' = ' + k.toFixed(1); (bad[key] = bad[key] || []).push(s.slice(0, 28)); }
  }
  var pale = Object.keys(bad).map(function (k) { return k + ': ' + bad[k].slice(0, 3).join(' | ') + (bad[k].length > 3 ? ' (+' + (bad[k].length - 3) + ')' : ''); });
  var wide = [].filter.call(document.querySelectorAll('main *'), function (e) { return e.scrollWidth > e.clientWidth + 2 && e.clientWidth > 20 && /auto|scroll/.test(getComputedStyle(e).overflowX); }).map(function (e) { return e.className.toString().slice(0, 50); });
  return { path: location.pathname, settled: q >= 4, tall: Math.max.apply(null, [].map.call(document.querySelectorAll('main, main > *'), function (e) { return e.scrollHeight; })), pale: pale, sideways: wide.slice(0, 4) };
};
;window.__fix = async function () {
  var css = (await (await fetch('/__q-season')).json()).css;
  // The old over-wide colour rules go; the branch's own sheet comes after everything.
  var drop = function (list) { for (var i = list.cssRules.length - 1; i >= 0; i--) { var r = list.cssRules[i]; if (r.selectorText && /style\*="background(-color)?:#f97316" i/.test(r.selectorText)) list.deleteRule(i); else if (r.cssRules && r.cssRules.length) drop(r); } };
  [].forEach.call(document.styleSheets, function (s) { try { drop(s); } catch (e) {} });
  var sheet = new CSSStyleSheet();
  sheet.replaceSync(css + '\nhtml:not(.dark) :is(.admin-shell, .employee-portal-shell) thead th :is(.text-slate-400, .text-slate-500, .text-slate-600):not(:where(thead th .bg-white, thead th .bg-white *)) { color: var(--phx-pale-on-dark); }');
  document.adoptedStyleSheets = document.adoptedStyleSheets.concat(sheet);
  var did = [], $ = function (q, r) { return [].slice.call((r || document).querySelectorAll(q)); };
  // CrmPanel's head
  $('main .sm\\:justify-end.flex-wrap').forEach(function (e) { if (/min-w-0 flex-wrap gap-2 sm:justify-end/.test(e.className)) { var words = e.previousElementSibling; if (words) { words.style.flexGrow = 1; words.style.flexBasis = '40%'; did.push('panel head'); } } });
  // Make It Happen: four figures two and two
  $('main div').forEach(function (e) { if (/basis-\[13rem\]/.test(e.className) && e.children.length === 4) { [].forEach.call(e.children, function (c) { c.style.flexBasis = '40%'; }); did.push('four figures'); } });
  $('main button').forEach(function (b) { if (/^(Clear|Save plan)$/.test(b.textContent.trim())) { b.style.justifyContent = 'center'; did.push('centred ' + b.textContent.trim()); } });
  // Vacation: day part on its own row
  $('main span').forEach(function (s) { if (s.textContent.trim() === 'Day part' && s.children.length === 0) { s.parentElement.style.gridColumn = 'span 2 / span 2'; did.push('day part'); } });
  // Tables whose columns moved
  $('main table').forEach(function (t) { var w = $('col', t).map(function (c) { return c.style.width; }).join(' ');
    var to = { '12% 22% 20% 30% 16%': '12% 20% 17% 28% 23%', '18% 30% 20% 32%': '22% 27% 20% 31%' }[w]; if (to) { to = to.split(' '); $('col', t).forEach(function (c, i) { c.style.width = to[i]; }); did.push('columns'); } });
  // A doctor's name beside his speciality
  $('main td span[dir=auto].font-semibold').forEach(function (e) { if (/block font-semibold leading-5 text-slate-900/.test(e.className)) { e.style.textAlign = 'left'; } });
  // Incentive
  $('main div').forEach(function (e) { if (/grid-cols-\[1fr_80px_1fr\]/.test(e.className)) { e.style.gridTemplateColumns = '1fr 104px 1fr'; $('span', e).forEach(function (s) { s.style.whiteSpace = 'nowrap'; }); if (did.indexOf('payout') < 0) did.push('payout'); } });
  // Validation figures
  $('main div').forEach(function (e) { if (/grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5/.test(e.className)) { e.className = 'phx-tiles-5 gap-2'; e.style.setProperty('--tile-min', '11rem'); did.push('five figures'); } });
  return did;
};
