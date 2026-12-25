// What the server sends for the banner, through Next's own dynamic(): node server-draws.cjs
const fs = require("fs"), path = require("path"), cp = require("child_process");
const W = "F:/Phoenix Workforce/_wt-banner-with-page";
const req = require("module").createRequire(W + "/package.json");
const ts = req("typescript"), React = req("react"), { renderToPipeableStream } = req("react-dom/server");
const { Writable } = require("stream");
const HERE = W + "/src/components/employee-portal/identity-card.tsx";
function loader(override) {
  const cache = {};
  const load = (file) => {
    if (cache[file]) return cache[file].exports;
    const m = (cache[file] = { exports: {} });
    const src = override[file] ?? fs.readFileSync(file, "utf8");
    if (file.endsWith(".json")) return (m.exports = JSON.parse(src));
    const js = ts.transpileModule(src, { fileName: file, compilerOptions: { module: 1, target: 9, jsx: 4, esModuleInterop: true } }).outputText;
    const r = (d) => {
      if (d === "next/dynamic") return req("next/dist/shared/lib/app-dynamic");
      const base = d.startsWith("@/") ? W + "/src/" + d.slice(2) : d.startsWith(".") ? path.resolve(path.dirname(file), d).replace(/\\/g, "/") : null;
      if (!base) return req(d);
      for (const e of ["", ".ts", ".tsx", ".json"]) if (fs.existsSync(base + e) && fs.statSync(base + e).isFile()) return load(base + e);
      throw new Error("no " + d);
    };
    new Function("module", "exports", "require", js)(m, m.exports, r);
    return m.exports;
  };
  return load;
}
const draw = (Comp) => new Promise((done) => {
  let html = "", errs = [], first = null;
  const out = new Writable({ write(c, _e, cb) { html += c; if (first === null) setImmediate(() => { first = first ?? html.length; }); cb(); }, final(cb) { cb(); done({ html, errs, first }); } });
  const s = renderToPipeableStream(React.createElement(Comp, { data: { employee: { fullName: "Rowaida Samir El Bastawesy", roleLabel: "Medical Representative", hrId: "TEST-01", photoUrl: null } } }), { onShellReady() { s.pipe(out); }, onError(e) { errs.push(String(e.message || e).slice(0, 120)); } });
});
(async () => {
  const old = cp.execFileSync("git", ["-C", W, "show", "origin/main:src/components/employee-portal/identity-card.tsx"], { encoding: "utf8" });
  for (const [label, override] of [["live today", { [HERE]: old }], ["with the fix", {}]]) {
    const { html, errs } = await draw(loader(override)(HERE).IdentityCard);
    console.log(label + ":", html.length, "characters, name in it:", html.includes("Rowaida S. Bastawesy") || (html.match(/Rowaida[^<]*/) || ["no"])[0], ", errors:", errs.join("|") || "none");
  }
})();
