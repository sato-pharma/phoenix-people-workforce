// One-shot watcher (owner, 19 Dec 2026: "shrink the spare-laptop rule once PR 1333 is on main" ->
// "Windowless watcher"). Runs every 30 minutes from the scheduled task "Claude-SpareRuleShrink".
//
// When Phoenix's main AGENTS.md carries the spare laptop's Phoenix setup (PR 1333, or a roll-up that
// carried it), it replaces the full spare-laptop rule in ~/.claude/CLAUDE.md with the one line the
// owner approved, keeps a backup, logs, and deletes its own task. Until then it changes nothing.
// The condition is main's file, never the PR's state: a roll-up can land the change and CLOSE 1333.
//
//   node spare-rule-shrink-watch.mjs            the scheduled run
//   node spare-rule-shrink-watch.mjs --dry-run  say what it would do, change nothing
//   (test only) SPARE_SHRINK_CLAUDE_MD=<copy> SPARE_SHRINK_AGENTS_FILE=<file> point it at copies
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const HOME = os.homedir();
const TASK = 'Claude-SpareRuleShrink';
const GH = 'C:\\Program Files\\GitHub CLI\\gh.exe';
const CLAUDE_MD = process.env.SPARE_SHRINK_CLAUDE_MD || path.join(HOME, '.claude', 'CLAUDE.md');
const LOG = path.join(HOME, '.claude', 'logs', 'spare-rule-shrink.log');
const GIVE_UP = Date.parse('2027-01-31T00:00:00+02:00');
const DRY = process.argv.includes('--dry-run');
const TEST = Boolean(process.env.SPARE_SHRINK_CLAUDE_MD);

const MOVED = "The spare laptop runs Phoenix's dev server and tests";
const OLD_HEAD = '- 🔴 **THE SPARE LAPTOP RUNS THE DEV SERVER AND THE TESTS** — Ubuntu Server, BASH, `ssh phoenix-spare`, checkout';
const OLD_TAIL = '`spare-shots.ps1`, `spare-e2e.ps1`. Off the Wi-Fi: `sudo phoenix-netfix` at its keyboard, never re-type the password.';
const NEW = "- 🔴 **THE SPARE LAPTOP RUNS THE DEV SERVERS AND THE TESTS** — Ubuntu Server, BASH, `ssh phoenix-spare`; Phoenix's setup\n  there is in its AGENTS.md §4 (moved 19 Dec 2026).";

const cairo = () => new Date().toLocaleString('en-GB', { timeZone: 'Africa/Cairo', hour12: false });
const log = (m) => {
  const line = `${cairo()}  ${m}`;
  if (DRY || TEST) { console.log(line); return; }
  fs.mkdirSync(path.dirname(LOG), { recursive: true });
  fs.appendFileSync(LOG, `${line}\n`);
};
const removeTask = () => {
  if (DRY || TEST) { console.log(`(would delete task ${TASK})`); return; }
  try { execFileSync('schtasks.exe', ['/Delete', '/TN', TASK, '/F'], { stdio: 'ignore' }); } catch {}
};

function mainAgents() {
  if (process.env.SPARE_SHRINK_AGENTS_FILE) return fs.readFileSync(process.env.SPARE_SHRINK_AGENTS_FILE, 'utf8');
  return execFileSync(GH, ['api', '-H', 'Accept: application/vnd.github.raw', 'repos/sato-pharma/phoenix-people-workforce/contents/AGENTS.md?ref=main'], {
    encoding: 'utf8', timeout: 60000, windowsHide: true,
  });
}

try {
  if (Date.now() > GIVE_UP) { log('gave up: main never carried the moved rule by 31 Jan 2027; CLAUDE.md left whole'); removeTask(); process.exit(0); }
  let agents;
  try { agents = mainAgents(); } catch (e) { log(`main's AGENTS.md could not be read (${String(e.message).split('\n')[0]}); will try again`); process.exit(0); }
  if (!agents.includes(MOVED)) { if (DRY || TEST) log('not on main yet; nothing changed'); process.exit(0); }

  const text = fs.readFileSync(CLAUDE_MD, 'utf8');
  if (text.includes(NEW)) { log('already shrunk; removing the task'); removeTask(); process.exit(0); }
  const a = text.indexOf(OLD_HEAD);
  const b = a < 0 ? -1 : text.indexOf(OLD_TAIL, a);
  if (a < 0 || b < 0) { log('the spare-laptop rule in CLAUDE.md no longer matches the approved old text; left it untouched for a session to do by hand'); removeTask(); process.exit(0); }
  const out = text.slice(0, a) + NEW + text.slice(b + OLD_TAIL.length);
  if (DRY) { log(`would shrink the rule: ${text.length} -> ${out.length} chars`); process.exit(0); }
  const backup = path.join(path.dirname(CLAUDE_MD), TEST ? 'claude-md.pre-spare-shrink.bak' : path.join('backups', 'claude-md-pre-spare-shrink.md'));
  fs.mkdirSync(path.dirname(backup), { recursive: true });
  fs.writeFileSync(backup, text);
  const tmp = `${CLAUDE_MD}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, out);
  fs.renameSync(tmp, CLAUDE_MD);
  log(`shrank the spare-laptop rule: CLAUDE.md ${text.length} -> ${out.length} chars; backup ${backup}`);
  removeTask();
} catch (e) {
  log(`error: ${String(e.message).split('\n')[0]}`);
}
