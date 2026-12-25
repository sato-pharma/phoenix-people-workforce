// 127.0.0.77:3000 (this computer only) -> the test app on 127.0.0.1:3000.
// It refuses every write, so a look-only visit can never save or send anything, puts the page walker into each
// page, and shows a "waiting" page that reloads itself while the test app restarts.
const http = require("http");
const net = require("net");
const fs = require("fs");
const path = require("path");
const DIR = __dirname;
const LOG = path.join(DIR, "tablet.jsonl");
const refused = [];
const PORT = () => { try { return Number(fs.readFileSync(path.join(DIR, 'port.txt'), 'utf8')) || 3000; } catch { return 3000; } };

function forward(req, res, isDoc) {
  const headers = { ...req.headers };
  if (isDoc) headers["accept-encoding"] = "identity";
  const up = http.request({ host: "127.0.0.1", port: PORT(), method: req.method, path: req.url, headers }, (r) => {
    const h = { ...r.headers };
    const html = isDoc && /text\/html/.test(h["content-type"] || "");
    if (!html) {
      res.writeHead(r.statusCode, h);
      r.pipe(res);
      return;
    }
    if (r.statusCode >= 502 && r.statusCode <= 504) {
      r.resume();
      return waiting(res, r.statusCode);
    }
    delete h["content-length"];
    // This page is shown inside my own fixed-width frame, on this computer only.
    delete h["x-frame-options"];
    if (h["content-security-policy"]) h["content-security-policy"] = String(h["content-security-policy"]).replace(/frame-ancestors[^;]*;?/g, "");
    res.writeHead(r.statusCode, h);
    const nonce = (/nonce-([^'\s;]+)/.exec(h["content-security-policy"] || "") || [])[1] || "";
    let held = "";
    let done = false;
    r.on("data", (d) => {
      if (done) return void res.write(d);
      held += d.toString("latin1");
      const at = held.indexOf("<head>");
      if (at >= 0) {
        held = held.slice(0, at + 6) + "<script nonce=\"" + nonce + "\">" + fs.readFileSync(path.join(DIR, "walk-tab.js"), "latin1") + "</script>" + held.slice(at + 6);
        res.write(Buffer.from(held, "latin1"));
        done = true;
      } else if (held.length > 200000) {
        res.write(Buffer.from(held, "latin1"));
        done = true;
      }
    });
    r.on("end", () => {
      if (!done) res.write(Buffer.from(held, "latin1"));
      res.end();
    });
    // The test app died in the middle of a page: let the page ask again by itself.
    r.on("error", () => {
      if (res.writableEnded) return;
      if (!done) res.write(Buffer.from(held, "latin1"));
      res.end('<meta http-equiv="refresh" content="8">');
    });
  });
  up.on("error", () => {
    if (res.headersSent) return res.destroy();
    if (isDoc) return waiting(res, "no answer");
    res.writeHead(502);
    res.end();
  });
  res.on("close", () => up.destroy());
  req.pipe(up);
}
function waiting(res, why) {
  res.writeHead(200, { "content-type": "text/html", "cache-control": "no-store" });
  res.end(`<title>Waiting</title><meta http-equiv="refresh" content="6"><main>Waiting for the test app (${why})</main>`);
}
const server = http.createServer((req, res) => {
  if (req.url.startsWith("/__walk.js")) {
    res.writeHead(200, { "content-type": "text/javascript", "cache-control": "no-store" });
    return res.end(fs.readFileSync(path.join(DIR, "walk-tab.js")));
  }
  if (req.url.startsWith("/__log")) {
    let b = "";
    req.on("data", (d) => (b += d));
    req.on("end", () => {
      fs.appendFileSync(LOG, b.replace(/\n/g, " ") + "\n");
      res.writeHead(204);
      res.end();
    });
    return;
  }
  if (req.url.startsWith("/__frame")) {
    res.writeHead(200, { "content-type": "text/html", "cache-control": "no-store" });
    return res.end('<!doctype html><title>Tablet check</title><body style="margin:0;background:#334155;display:grid;justify-items:center;align-content:start;min-height:100vh"><iframe id="f" src="/employee-portals" style="border:0;width:800px;height:1180px;background:#fff"></iframe>');
  }
  if (req.url.startsWith("/__q-")) { res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }); let q = "{}"; try { q = fs.readFileSync(path.join(DIR, req.url.slice(3).replace(/[^a-z-]/g, "") + ".json")); } catch {} return res.end(q); }
  if (req.url.startsWith("/__nap")) {
    return void setTimeout(() => {
      res.writeHead(200, { "cache-control": "no-store" });
      res.end("ok");
    }, 600);
  }
  if (req.url.startsWith("/__refused")) {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify(refused.slice(-60)));
  }
  if (req.method !== "GET" && req.method !== "HEAD" && !(req.method === "POST" && req.url.split("?")[0] === "/api/marketing-requests/roi-tracker")) {
    refused.push(req.method + " " + req.url.slice(0, 90));
    req.resume();
    res.writeHead(403, { "content-type": "application/json" });
    return res.end(JSON.stringify({ error: "Nothing was saved: this is a look-only visit." }));
  }
  const isDoc = /text\/html/.test(req.headers.accept || "") && !req.headers.rsc && !req.url.startsWith("/api/") && !req.url.startsWith("/_next/");
  forward(req, res, isDoc);
});
server.on("upgrade", (req, c, head) => {
  const s = net.connect(PORT(), "127.0.0.1", () => {
    let t = `GET ${req.url} HTTP/1.1\r\n`;
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const k = req.rawHeaders[i];
      let v = req.rawHeaders[i + 1];
      if (/^origin$/i.test(k)) v = "http://127.0.0.1:" + PORT();
      t += `${k}: ${v}\r\n`;
    }
    s.write(t + "\r\n");
    if (head && head.length) s.write(head);
    s.pipe(c);
    c.pipe(s);
  });
  s.on("error", () => c.destroy());
  c.on("error", () => s.destroy());
});
server.requestTimeout = 0;
server.keepAliveTimeout = 120000;
const more = ["127.0.0.86", "127.0.0.87"].map((h) => { const s = http.createServer(server.listeners("request")[0]); s.on("upgrade", server.listeners("upgrade")[0]); s.requestTimeout = 0; s.keepAliveTimeout = 120000; s.listen(3000, h); return s; });
server.listen(3000, "127.0.0.85", () => console.log("listening .85 .86 .87 pid", process.pid));
setTimeout(() => process.exit(0), 3 * 3600e3);
