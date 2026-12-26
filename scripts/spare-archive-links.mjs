#!/usr/bin/env node
/*
  EACH FILE GOES TO THE SPARE ONCE (owner, 24 Dec 2026: "شيل التكرار").

  The document archive keeps most files under two or three names (html/2026-12-23/x.html and _by-source/html/.../x.html)
  that are ONE file on this laptop's disk (hard links). rclone does not know that: it carried every name, so 8.6 of the
  20.8 GB went over the slow Wi-Fi twice and lay twice on the spare's disk. This gives the spare the same second names,
  made there, with nothing carried. Called by spare-archive-copy.ps1 around rclone:

    plan <folder here> <folder on the spare>      BEFORE rclone. A missing name whose file is already there under another
                                                  name is made there now. When none of its names is there, one is left for
                                                  rclone and the others go to exclude.txt and pending.json.
    finish <folder on the spare>                  AFTER rclone: makes the names in pending.json, if their file arrived.
    existing <folder here> <folder on the spare>  BY HAND, once: names already carried twice become one file. The spare
                                                  compares the two byte by byte first; different = both left as they are.
  --dry with any of them: count only, change nothing.

  🔴 NO NAME EVER DISAPPEARS and nothing is deleted here. The spare makes the new name beside the old one and swaps it in,
  and only for a file whose size and time are the ones on this laptop. rclone writes a changed file under a new name and
  swaps it in, so a later change to one name never touches the other. When any of this fails, spare-archive-copy.ps1
  carries every name as before; a name left over is made the next night.
*/
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { spawn } from 'node:child_process';

const argv = process.argv.slice(2), dry = argv.includes('--dry'), [mode, ...rest] = argv.filter((a) => a !== '--dry');
const work = process.env.PHX_LINKS_DIR || path.join(os.homedir(), '.claude', 'logs', 'spare-archive-links');
const excludeFile = path.join(work, 'exclude.txt'), pendingFile = path.join(work, 'pending.json');
const SSH = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe');
const mb = (n) => `${(n / 1048576).toFixed(0)} MB`;

// Runs on the spare. Its input ends with a line END: Windows OpenSSH does not always pass on the end of the input.
const REMOTE = `
import sys, os, json, filecmp
print('READY', flush=True)
job = json.loads(sys.stdin.readline())
root = os.path.realpath(os.path.join(os.path.expanduser('~'), job['root']))
home = os.path.realpath(os.path.expanduser('~'))
if not root.startswith(home + '/archive-'): sys.exit('refused root ' + root)
out = sys.stdout
if job['do'] == 'list':
    for d, _, names in os.walk(root):
        for n in names:
            p = os.path.join(d, n)
            try: s = os.lstat(p)
            except FileNotFoundError: continue
            out.write(json.dumps([os.path.relpath(p, root), s.st_size, s.st_mtime, s.st_ino]) + '\\n')
    out.write('END\\n'); sys.exit(0)
r = dict(made=0, already=0, saved=0, waiting=0, different=0, failed=0, notes=[])
def note(k, m):
    r[k] += 1
    if len(r['notes']) < 5: r['notes'].append(k + ': ' + m)
def inside(rel):
    p = os.path.normpath(os.path.join(root, rel))
    if not p.startswith(root + '/') or not os.path.realpath(os.path.dirname(p)).startswith(root): raise ValueError('outside the folder: ' + rel)
    return p
for line in sys.stdin:
    if line.strip() == 'END': break
    q = json.loads(line); tmp = None
    try:
        src, dst = inside(q['src']), inside(q['dst'])
        right = lambda s: s.st_size == q['size'] and abs(s.st_mtime - q['time']) < 2
        try: s = os.lstat(src)
        except FileNotFoundError: note('waiting', q['src']); continue
        if not right(s): note('waiting', q['src']); continue
        try: d = os.lstat(dst)
        except FileNotFoundError: d = None
        if d and (d.st_dev, d.st_ino) == (s.st_dev, s.st_ino): r['already'] += 1; continue
        if d and right(d):
            if not filecmp.cmp(src, dst, shallow=False): note('different', q['dst']); continue
            if d.st_nlink == 1: r['saved'] += d.st_size
        elif d and not q.get('replace'): note('different', q['dst']); continue
        if job.get('dry'): r['made'] += 1; continue
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        t = os.path.join(os.path.dirname(dst), '.phx-link-%d' % os.getpid())
        os.link(src, t); tmp = t
        os.replace(t, dst); tmp = None
        r['made'] += 1
    except Exception as e: note('failed', q.get('dst', '?') + ' ' + repr(e))
    finally:
        if tmp and os.path.lexists(tmp): os.unlink(tmp)
out.write(json.dumps(r) + '\\nEND\\n')
`;

// One sign-in. The work is sent only after the spare says READY: now and then a connection hangs while it opens (24 Dec
// 2026, and "gave no answer in 45 s" in spare-tunnel.log), so one with no READY in 30 seconds is dropped, nothing sent.
function once(job, lines, minutes) {
  return new Promise((resolve, reject) => {
    const code = Buffer.from(REMOTE).toString('base64');
    const p = spawn(SSH, ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', '-o', 'ServerAliveInterval=15', 'phoenix-spare', `nice -n 15 ionice -c 3 python3 -c "$(echo ${code} | base64 -d)"`], { windowsHide: true });
    const out = []; let err = '', ready = false, stop;
    const giveUp = (after, m, again) => { clearTimeout(stop); stop = setTimeout(() => { p.kill(); reject(Object.assign(new Error(m), { again })); }, after); };
    giveUp(30000, 'the connection to the spare hung while opening', true);
    p.stdout.on('data', (d) => {
      out.push(d);
      if (!ready && Buffer.concat(out).toString('utf8').startsWith('READY\n')) {
        ready = true; giveUp(minutes * 60000, `no answer from the spare in ${minutes} minutes`, false);
        p.stdin.write([JSON.stringify({ ...job, dry }), ...lines.map((l) => JSON.stringify(l)), 'END', ''].join('\n'));
      }
    });
    p.stderr.on('data', (d) => { err += d; }); p.stdin.on('error', () => {});
    p.on('error', (e) => { clearTimeout(stop); reject(e); });
    p.on('close', (c) => {
      clearTimeout(stop);
      const got = Buffer.concat(out).toString('utf8').split('\n').filter(Boolean);
      if (c !== 0 || got.pop() !== 'END') reject(Object.assign(new Error(`the spare answered ${c}: ${err.trim().split('\n').slice(-2).join(' | ').slice(0, 300)}`), { again: !ready })); else resolve(got.slice(1));
    });
  });
}
async function spare(job, lines, minutes) {
  for (let i = 1; ; i++) { try { return await once(job, lines, minutes); } catch (e) { if (!e.again || i >= 4) throw e; await new Promise((r) => { setTimeout(r, 5000); }); } }
}
const link = async (root, asks, minutes = 30) => (asks.length ? JSON.parse((await spare({ do: 'link', root }, asks, minutes))[0]) : { made: 0, already: 0, saved: 0, waiting: 0, different: 0, failed: 0, notes: [] });

// Password and key files never go to the spare (spare-passwords.exclude is the same rule for rclone).
const SECRET = /^\.env|\.(pem|key|p12|pfx|jks|keystore|ppk|kdbx)$|(password|credential|secret).*\.(txt|csv|json)$/i;

// Files with more than one name here: [[{ name, size, time }, ...], ...]
function groupsHere(root) {
  const seen = new Map();
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name), name = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { walk(p, name); continue; }
      // Excel's lock files are never copied; names with these signs are written differently by rclone, so they are left to it.
      if (!e.isFile() || e.name.startsWith('~$') || SECRET.test(e.name) || /[\uFF01-\uFF5E\u2400-\u2426]/.test(name)) continue;
      let s; try { s = fs.statSync(p, { bigint: true }); } catch { continue; }
      if (s.nlink < 2n || s.size === 0n) continue;
      if (!seen.has(s.ino)) seen.set(s.ino, []);
      seen.get(s.ino).push({ name, size: Number(s.size), time: Number(s.mtimeNs) / 1e9 });
    }
  };
  walk(root, ''); return [...seen.values()].filter((g) => g.length > 1);
}
async function namesThere(root) {
  const m = new Map(); for (const l of await spare({ do: 'list', root }, [], 5)) { const [n, size, time, ino] = JSON.parse(l); m.set(n, { size, time, ino }); } return m;
}
const same = (f, t) => t && t.size === f.size && Math.abs(t.time - f.time) < 2;
const ask = (src, f, there) => ({ src: src.name, dst: f.name, size: f.size, time: f.time, replace: Boolean(there.get(f.name)) });
const tell = (r) => `${r.made} made${r.failed ? `, ${r.failed} FAILED` : ''}${r.different ? `, ${r.different} differ and were left` : ''}${r.waiting ? `, ${r.waiting} waiting for their file` : ''}${r.notes.length ? ` (${r.notes.slice(0, 2).join(' | ')})` : ''}`;

try {
  if (mode === 'plan') {
    fs.mkdirSync(work, { recursive: true }); fs.writeFileSync(excludeFile, ''); fs.writeFileSync(pendingFile, '[]');
    const [here, root] = rest, groups = groupsHere(here), there = await namesThere(root), now = [], later = [];
    for (const g of groups) {
      const missing = g.filter((f) => !same(f, there.get(f.name))); if (!missing.length) continue;
      const have = g.find((f) => same(f, there.get(f.name)));
      if (have) now.push(...missing.map((f) => ask(have, f, there))); else later.push(...missing.slice(1).map((f) => ask(missing[0], f, there)));
    }
    const r = await link(root, now);
    fs.writeFileSync(pendingFile, JSON.stringify(later));
    fs.writeFileSync(excludeFile, later.map((l) => '/' + l.dst.replace(/[\\*?[\]{}]/g, '\\$&')).join('\n') + '\n');
    console.log(`second names made without carrying: ${tell(r)}; ${later.length} more wait for this night's files (${mb(later.reduce((n, l) => n + l.size, 0))} not carried twice)`);
  } else if (mode === 'finish') {
    const later = JSON.parse(fs.readFileSync(pendingFile, 'utf8')), r = await link(rest[0], later);
    if (!dry && !r.failed && !r.waiting) fs.writeFileSync(pendingFile, '[]');
    console.log(`second names of the new files: ${tell(r)}`);
    if (r.failed || r.waiting) process.exitCode = 1;
  } else if (mode === 'existing') {
    const [here, root] = rest, there = await namesThere(root), asks = [];
    for (const g of groupsHere(here)) { const have = g.filter((f) => same(f, there.get(f.name))); asks.push(...have.slice(1).filter((f) => there.get(f.name).ino !== there.get(have[0].name).ino).map((f) => ask(have[0], f, there))); }
    const r = await link(root, asks, 60);
    console.log(`carried twice: ${asks.length} names; ${tell(r)}; ${mb(r.saved)} freed on the spare${dry ? ' (dry run, nothing changed)' : ''}`);
    if (r.failed) process.exitCode = 1;
  } else { console.error('usage: plan <here> <there> | finish <there> | existing <here> <there> [--dry]'); process.exitCode = 2; }
} catch (e) { console.log(`links step failed: ${e.message}`); process.exitCode = 1; }
