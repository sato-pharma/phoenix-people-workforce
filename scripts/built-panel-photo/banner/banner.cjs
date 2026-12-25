// The identity banner, old and new, in a real browser: node banner.cjs <old-file> <new-file> <names.json>
// Writes banner-app.js (react + both banners, bundled by hand) and the server-drawn HTML of the new one.
const fs = require("fs"), path = require("path");
const W = "F:/Phoenix Workforce/_wt-banner-with-page";
const req = require("module").createRequire(W + "/package.json");
(async () => {
  const swc = req("next/dist/build/swc"); await swc.loadBindings();
  const clean = (c) => c.replace(/\/\*[\s\S]*?\*\//, "");
  const js = (src, tsx) => swc.transformSync(src, { jsc: { parser: { syntax: "typescript", tsx }, transform: { react: { runtime: "automatic" } }, target: "es2022" }, module: { type: "commonjs" } }).code;
  const IMG = 'const React=require("react");exports.default=function Image(p){return React.createElement("img",{src:p.src,alt:p.alt,className:p.className,style:Object.assign({position:"absolute",inset:0,width:"100%",height:"100%"},p.style)})};exports.__esModule=true;';
  const mods = {}; // id -> code
  const real = (id) => fs.realpathSync(req.resolve(id));
  const addFile = (file) => {
    const id = file.replace(/\\/g, "/"); if (mods[id] !== undefined) return id; mods[id] = "";
    let src = fs.readFileSync(file, "utf8"); if (/\.tsx?$/.test(file)) src = js(src, file.endsWith("x"));
    mods[id] = src.replace(/require\((["'])([^"']+)\1\)/g, (_, _q, d) => {
      if (/\.development\.js$/.test(d)) return "{}";
      if (d === "next/image") { mods.IMG = IMG.replace('require("react")', `require(${JSON.stringify(addFile(real("react")))})`); return 'require("IMG")'; }
      if (d.startsWith("@/")) { for (const e of [".ts", ".tsx"]) if (fs.existsSync(W + "/src/" + d.slice(2) + e)) return `require(${JSON.stringify(addFile(W + "/src/" + d.slice(2) + e))})`; throw new Error("no " + d); }
      if (d.startsWith(".")) { const base = path.resolve(path.dirname(file), d); for (const e of ["", ".js", ".ts", ".tsx"]) if (fs.existsSync(base + e) && fs.statSync(base + e).isFile()) return `require(${JSON.stringify(addFile(base + e))})`; throw new Error("no " + d + " from " + file); }
      return `require(${JSON.stringify(addFile(require("module").createRequire(file).resolve(d)))})`;
    });
    return id;
  };
  const dir = W + "/src/components/phoenix-signature-card/";
  const [oldFile, newFile] = [dir + ".old-card.tsx", dir + "PhoenixSignatureCard.tsx"];
  fs.writeFileSync(oldFile, req("child_process").execFileSync("git", ["-C", W, "show", "origin/main:src/components/phoenix-signature-card/PhoenixSignatureCard.tsx"], { encoding: "utf8" }));
  let ids; try { ids = { react: addFile(real("react")), client: addFile(real("react-dom/client")), old: addFile(oldFile), neu: addFile(newFile) }; } finally { fs.unlinkSync(oldFile); }
  const boot = `var M=${JSON.stringify(mods).replace(/</g, "\\u003c")},C={};var process={env:{NODE_ENV:"production"}};function R(id){if(C[id])return C[id].exports;var m=C[id]={exports:{}};new Function("module","exports","require","process",M[id])(m,m.exports,R,process);return m.exports;}
var React=R(${JSON.stringify(ids.react)}),DOM=R(${JSON.stringify(ids.client)}),Old=R(${JSON.stringify(ids.old)}).PhoenixSignatureCard,New=R(${JSON.stringify(ids.neu)}).PhoenixSignatureCard;`;
  fs.writeFileSync("banner-app.js", boot);
  // the server's own drawing of the new banner
  const server = req("react-dom/server"), cache = {};
  const run = (id) => { if (id === ids.react) return req("react"); if (/react\/jsx-runtime\.js$/.test(id)) return req("react/jsx-runtime"); if (/react-dom\/index\.js$/.test(id)) return req("react-dom"); if (cache[id]) return cache[id].exports; const m = (cache[id] = { exports: {} }); new Function("module", "exports", "require", "process", mods[id])(m, m.exports, run, process); return m.exports; };
  const New = run(ids.neu).PhoenixSignatureCard, people = JSON.parse(fs.readFileSync("names.json", "utf8"));
  const PHOTO = "phone-face.png";
  fs.writeFileSync("banner-ssr.json", JSON.stringify(people.map((p) => ({ p, html: server.renderToString(req("react").createElement(New, { ...p, photoSrc: null, logoSrc: "" })) }))));
  console.log("modules", Object.keys(mods).length, "people", people.length, PHOTO ? "" : "");
})().catch((e) => { console.error(e); process.exit(1); });
