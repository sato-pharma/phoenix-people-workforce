#!/usr/bin/env node
// What is on the owner's USB drive, searchable while it is unplugged (his word, 26 Dec 2026).
//   node usb-find.mjs <words>        every word must be in the path; Arabic spellings are folded; --all shows every hit
//   node usb-find.mjs --refresh      only while the drive is plugged in: writes the full list again
//   node usb-find.mjs --status
// The list lives in ~/.claude/usb-drive (never in Git: it holds people's names).
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const DIR = path.join(os.homedir(), ".claude", "usb-drive"), LIST = path.join(DIR, "usb-files.tsv"), META = path.join(DIR, "usb-files.json");
const VOL = "\\\\?\\Volume{f2689282-0000-0000-0000-100008000000}\\"; const HOURLY = "PHX backup\\08-worktree-uncommitted";
const args = process.argv.slice(2), flag = (f) => args.includes(f); const here = () => { try { return fs.readdirSync(VOL).length > 0; } catch { return false; } };
const letter = () => { for (const c of "DEFGHIJKLMNOPQRSTUVWXYZ") try { if (fs.existsSync(`${c}:\\Moved from laptop - 26 Dec 2026`) && fs.existsSync(`${c}:\\Recovered External Drive`)) return c + ":\\"; } catch {} return null; };
const fold = (s) => s.toLowerCase().normalize("NFKC").replace(/[\u064B-\u0652\u0640]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/[_\-.\\/]+/g, " ");
if (flag("--refresh")) {
  if (!here()) { console.log("The USB drive is not plugged in; the list was not changed."); process.exit(3); }
  const rows = [], st = [""]; let hourly = 0, bad = 0; while (st.length) { const r = st.pop(); let es; try { es = fs.readdirSync(VOL + r, { withFileTypes: true }); } catch { bad++; continue; } for (const e of es) { const q = r ? r + "\\" + e.name : e.name; if (/^(\$RECYCLE\.BIN|System Volume Information)$/i.test(q) || e.isSymbolicLink()) continue; if (e.isDirectory()) { if (q === HOURLY) { hourly = 1; continue; } st.push(q); } else { let s = { size: 0, mtimeMs: 0 }; try { s = fs.statSync(VOL + q); } catch { bad++; } rows.push([s.size, new Date(s.mtimeMs).toISOString().slice(0, 10), q].join("\t")); } } }
  rows.sort(); fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(LIST + ".part", rows.join("\n") + "\n"); fs.renameSync(LIST + ".part", LIST);
  fs.writeFileSync(META, JSON.stringify({ complete: true, when: new Date().toISOString(), files: rows.length, unreadable: bad, leftOut: hourly ? [HOURLY + " (old hourly copies of unsaved work)"] : [] }, null, 1)); console.log(`list written: ${rows.length} files, unreadable ${bad}`); process.exit(0);
}
if (!fs.existsSync(LIST)) { console.log("No list yet: plug in the USB drive and run --refresh."); process.exit(2); }
const meta = JSON.parse(fs.readFileSync(META, "utf8")), L = letter(); const foot = () => { console.log(L ? `\nThe drive IS plugged in, at ${L}` : "\nThe drive is NOT plugged in. Ask him: وصّل الـUSB"); if (!meta.complete) console.log("THE LIST IS NOT COMPLETE, so \"not found\" is no proof. Missing: " + meta.missing.join("; ")); console.log(`List of ${meta.when.slice(0, 10)}, ${meta.files} files.`); };
if (flag("--status")) { foot(); process.exit(0); }
const words = args.filter((a) => !a.startsWith("--")).flatMap((a) => fold(a).split(" ")).filter(Boolean); if (!words.length) { console.log("Give the words to look for."); process.exit(2); }
const hits = fs.readFileSync(LIST, "utf8").split("\n").filter(Boolean).map((l) => l.split("\t")).filter(([, , p]) => { const f = fold(p); return words.every((w) => f.includes(w)); });
hits.sort((a, b) => { const n = (x) => words.every((w) => fold(path.win32.basename(x[2])).includes(w)) ? 0 : 1; return n(a) - n(b) || b[1].localeCompare(a[1]); });
console.log(`${hits.length} on the USB drive for: ${words.join(" ")}`); for (const [s, d, p] of hits.slice(0, flag("--all") ? 1e9 : 25)) console.log(`${(s / 1048576).toFixed(1).padStart(8)} MB  ${d}  ${L || ""}${p}`); if (hits.length > 25 && !flag("--all")) console.log(`… ${hits.length - 25} more (--all)`);
foot(); process.exit(hits.length ? 0 : 1);
