// node end.mjs <scratchpad> <words.txt> [--now] [--pretend]
// Waits for the uploader to end, compares every file with Google's own record of it, writes the words to send.
// --now: do not wait. --pretend: judge only what has arrived so far, to rehearse the good ending.
// Prints GOOD or SHORT on its last line. Changes nothing in Google Drive or on the external drive.
import fs from "fs";
import { execFileSync } from "child_process";
import { db, cloud } from "./lib.mjs";
const S = process.argv[2], out = process.argv[3], now = process.argv.includes("--now"), pretend = process.argv.includes("--pretend");
const J = (k) => JSON.parse(fs.readFileSync(`${S}/up/${k}.json`));
const PACK = { "Mamy android whatsapp.zip": J("wa").length, "PHX backup (locked, opens with the code backup key).tar.gz.age": J("phx").length };
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const alive = () => execFileSync("powershell.exe", ["-NoProfile", "-Command", "@(Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | ? { $_.CommandLine -like '*up/feed.mjs*' }).Count"], { encoding: "utf8" }).trim() !== "0";
if (!now) for (let gone = 0; gone < 3; ) { let up = true; try { up = alive(); } catch {} gone = up ? 0 : gone + 1; await sleep(gone ? 10 : 30); }

const F = "C:/Users/satoh/AppData/Local/Temp/claude/c303958639e1f41b/a0cee446-291c-483e-a16c-6efa2ee11754/scratchpad/up";
if (fs.existsSync(F + "/feed.log")) fs.copyFileSync(F + "/feed.log", S + "/up/feed.log");
const last = fs.readFileSync(`${S}/up/feed.log`, "utf8").trim().split("\n").at(-1);
const sent = new Map();
const later = fs.existsSync(F + "/state.jsonl") ? fs.readFileSync(F + "/state.jsonl", "utf8") : "";
for (const l of (fs.readFileSync(S + "/sent.jsonl", "utf8") + later).split("\n")) if (l) try { const x = JSON.parse(l); sent.set(x.rel, x); } catch {}
let all = [...J("files"), ...J("damaged")].map((x) => x.rel).concat(Object.keys(PACK));
let seen; for (let i = 0; ; i++) { try { const d = db(); try { seen = cloud(d); } finally { d.close(); } break; } catch (e) { if (i > 20) throw e; await sleep(15); } }
const good = (rel) => { const y = seen.get(rel), x = sent.get(rel); return !!(x && y && !y.id.startsWith("local") && y.p.includes(Buffer.from(x.md5))); };
if (pretend) all = all.filter(good);
const missing = all.filter((r) => !good(r)), n = (list) => list.reduce((a, r) => a + (PACK[r] ?? 1), 0).toLocaleString("en-US");
const differ = Number(/source problems (\d+)/.exec(last)?.[1] ?? 0);
fs.writeFileSync(`${S}/up/missing.txt`, missing.join("\n"));
const ok = missing.length === 0 && differ === 0;
fs.writeFileSync(out, ok
  ? `Your backup is finished. All ${n(all)} files are in Google Drive, in the folder Recovered External Drive, and every upload matches its original.`
  : `Your backup stopped before the end. ${n(all.filter(good))} of ${n(all)} files are in Google Drive and match. Please keep the external drive plugged in. Claude is looking into the rest.`);
console.log(`uploader's last line: ${last}`);
console.log(`uploads ${all.length}, matching ${all.length - missing.length}, missing ${missing.length}, source problems ${differ}`);
console.log(fs.readFileSync(out, "utf8"));
console.log(ok ? "GOOD" : "SHORT");
