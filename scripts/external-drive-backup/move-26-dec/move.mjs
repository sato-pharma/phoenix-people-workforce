// Moves named folders to the USB drive: copy (robocopy) -> compare every file by SHA-256 -> only then clear the original.
// node move.mjs copy | verify | clear | restore     Writes state beside itself. "clear" removes only files whose two fingerprints matched.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEST = "G:\\Moved from laptop - 26 Dec 2026";
const MF = "D:\\Moved from F - 23 Dec 2026";
const JOBS = [
  ["D:\\Moved from C - 23 Dec 2026", "Drive D\\Moved from C - 23 Dec 2026"],
  ["E:\\F-drive-archive-2026-11-07", "Drive E\\F-drive-archive-2026-11-07"],
  ["E:\\F-drive-archive-2026-12-04", "Drive E\\F-drive-archive-2026-12-04"],
  ["E:\\C-drive-archive-2026-12-04", "Drive E\\C-drive-archive-2026-12-04"],
  ["E:\\_Archives", "Drive E\\_Archives"],
  ["E:\\SIWA", "Drive E\\SIWA"],
  ["E:\\Direct Order Receipt Books\\Archive", "Drive E\\Direct Order Receipt Books\\Archive"],
  ["D:\\Design Tools\\_downloads", "Drive D\\Design Tools\\_downloads"],
  ["F:\\Driver backups", "Drive F\\Driver backups"],
  // everything in "Moved from F" except TigoGrow, which the Pedia card work uses
  ...fs.existsSync(MF) ? fs.readdirSync(MF, { withFileTypes: true }).filter((e) => e.isDirectory() && e.name !== "TigoGrow").map((e) => [path.join(MF, e.name), path.join("Drive D\\Moved from F - 23 Dec 2026", e.name)]) : [],
].map(([s, d]) => [s, path.join(DEST, d)]);
const L = (p) => "\\\\?\\" + p;
const log = (s) => { const t = new Date().toLocaleTimeString("en-GB", { timeZone: "Africa/Cairo" }) + " " + s; console.log(t); fs.appendFileSync(path.join(HERE, "move.log"), t + "\n"); };
function walk(root) {
  const files = [], links = [], st = [""];
  while (st.length) { const r = st.pop(); for (const e of fs.readdirSync(L(path.join(root, r)), { withFileTypes: true })) { const q = path.join(r, e.name); if (e.isSymbolicLink()) links.push(q); else if (e.isDirectory()) st.push(q); else files.push(q); } }
  return { files, links };
}
function robo(src, dst, extra = []) {
  const r = spawnSync("robocopy", [src, dst, "/E", "/COPY:DAT", "/DCOPY:DAT", "/XJ", "/SL", "/R:2", "/W:3", "/MT:4", "/NFL", "/NDL", "/NP", "/NJH", ...extra], { encoding: "utf8", maxBuffer: 1 << 26 });
  return { code: r.status, out: (r.stdout || "").trim() };
}
async function sha(p) { const h = createHash("sha256"); for await (const c of fs.createReadStream(L(p), { highWaterMark: 4 << 20 })) h.update(c); return h.digest("hex"); }
const mode = process.argv[2];
const disk = fs.statfsSync("G:\\");
if (mode === "copy") {
  for (const [s, d] of JOBS) { const t = Date.now(); const r = robo(s, d); log(`${r.code < 8 ? "copied" : "FAILED"} code=${r.code} ${Math.round((Date.now() - t) / 1000)}s ${s}`); if (r.code >= 8) log(r.out.slice(-1500)); }
  log("COPY END");
} else if (mode === "verify") {
  let ok = 0, bad = 0, bytes = 0; const out = fs.createWriteStream(path.join(HERE, "verified.tsv"));
  for (const [s, d] of JOBS) {
    const { files, links } = walk(s); if (links.length) log(`links inside ${s}: ${links.length}`);
    let i = 0, jobBad = 0;
    const work = async () => { while (i < files.length) { const f = files[i++]; let v = "MATCH", a = "", size = 0; try { size = fs.statSync(L(path.join(s, f))).size; const r = await Promise.all([sha(path.join(s, f)), sha(path.join(d, f))]); a = r[0]; if (r[0] !== r[1]) v = "DIFFERENT"; } catch (e) { v = "ERROR " + e.code; } if (v === "MATCH") { ok++; bytes += size; } else { bad++; jobBad++; log(`${v}: ${path.join(s, f)}`); } out.write([v, a, size, path.join(s, f), path.join(d, f)].join("\t") + "\n"); } };
    await Promise.all([work(), work()]);
    log(`compared ${files.length} files, ${jobBad} not matching: ${s}`);
  }
  out.end(); log(`VERIFY END ok=${ok} bad=${bad} GB=${(bytes / 2 ** 30).toFixed(2)}`);
} else if (mode === "clear") {
  // Only a file whose fingerprints matched, and which has not changed since (size and time equal to its copy), is cleared.
  const rows = fs.readFileSync(path.join(HERE, "verified.tsv"), "utf8").split("\n").filter(Boolean).map((l) => l.split("\t"));
  let n = 0, kept = 0;
  for (const [v, , size, s, d] of rows) {
    if (v !== "MATCH") { kept++; continue; }
    try { const a = fs.statSync(L(s)), b = fs.statSync(L(d)); if (a.size !== +size || b.size !== +size || Math.abs(a.mtimeMs - b.mtimeMs) > 2500) { kept++; log(`kept, changed since: ${s}`); continue; } try { fs.unlinkSync(L(s)); } catch (e) { if (e.code !== "EPERM") throw e; fs.chmodSync(L(s), 0o666); fs.unlinkSync(L(s)); } n++; } catch (e) { kept++; log(`kept, ${e.code}: ${s}`); }
  }
  for (const [s] of JOBS) { const dirs = [""]; const st = [""]; while (st.length) { const r = st.pop(); let es; try { es = fs.readdirSync(L(path.join(s, r)), { withFileTypes: true }); } catch { continue; } for (const e of es) if (e.isDirectory() && !e.isSymbolicLink()) { const q = path.join(r, e.name); st.push(q); dirs.push(q); } } for (const r of dirs.sort((a, b) => b.length - a.length)) try { fs.rmdirSync(L(path.join(s, r))); } catch {} log(`${fs.existsSync(s) ? "STILL THERE" : "cleared"}: ${s}`); }
  log(`CLEAR END cleared=${n} kept=${kept}`);
} else if (mode === "restore") {
  // What the hourly backups and the undo notes need goes back to E:. The hourly unsaved-work copies stay on the USB drive.
  const r = robo("G:\\PHX backup", "E:\\PHX backup", ["/XD", "G:\\PHX backup\\08-worktree-uncommitted"]); log(`restore code=${r.code}`); if (r.code >= 8) log(r.out.slice(-1500));
  let ok = 0, bad = 0;
  for (const e of fs.readdirSync("G:\\PHX backup", { withFileTypes: true })) { if (e.name === "08-worktree-uncommitted") continue; const list = e.isDirectory() ? walk(path.join("G:\\PHX backup", e.name)).files.map((f) => path.join(e.name, f)) : [e.name]; for (const f of list) { try { if ((await sha(path.join("G:\\PHX backup", f))) === (await sha(path.join("E:\\PHX backup", f)))) ok++; else { bad++; log("DIFFERENT " + f); } } catch (x) { bad++; log(`${x.code} ${f}`); } } }
  log(`RESTORE END ok=${ok} bad=${bad}`);
} else { console.log(JOBS.map((j) => j.join("  ->  ")).join("\n")); console.log(`G: free ${(disk.bavail * disk.bsize / 2 ** 30).toFixed(1)} GB`); }
