#!/usr/bin/env python3
"""Runs a heavy picture or video job on the SPARE laptop and brings the results home.

Owner, 26 Dec 2026: "Move them" - one night's film took 1 to 1.8 GB of the 16 GB main laptop, more than a whole clean-up freed.

  python ~/.claude/scripts/spare-job.py --root "F:/Phoenix Workforce/New Year Film 2027" --cwd work -- \
      "for i in 0 1 2; do python solo.py part $i 3 & done; wait"

  --root    the job's whole folder. It is copied to the spare; later runs send only what changed.
  --cwd     the folder inside it where the command runs (default: the root itself).
  --skip    a pattern the job does not need, relative to the root ("work/set/raw*"). Repeatable. Saves the first copy.
  --also    another file or folder the job reads outside the root. Files named in the scripts as "F:/..." and fonts
            named in them (bahnschrift.ttf) are found and sent by themselves.
  --arabic  join and turn Arabic text by itself. Off by default: Pillow on this laptop cannot, so scripts written here do it
            themselves (or draw it broken), and both laptops must draw the same picture.
  --need    memory the job wants, in MB (default 1500). It waits up to --wait-minutes (10) for that much to be free.
  --resume  the connection dropped or the session ended: follow the running job, or bring its results home.
  --status  what the spare is doing and how much room it has.

The command is BASH. `python` there has numpy, pillow, cv2, scipy, scikit-image, imageio-ffmpeg, fontTools, pillow_heif at
this laptop's own versions; ffmpeg and node are there too. Run it with run_in_background: true and act on the notification.

Safe by construction: a password or key file (.env*, *.pem, *credential* …) is never sent, even when a script or --also
names it. Nothing is deleted on either laptop. A file the spare no longer needs is moved to the job's `aside`
folder; a result never replaces a file changed here since it was sent (it lands beside it as name.from-spare.ext). The job
runs below the dev server's priority, under a memory limit, one job at a time, and goes on if the Wi-Fi drops.

Exit: the job's own code · 5 no room on the spare · 6 the spare does not answer · 7 a job from this folder is still
running (--resume) · 8 bad arguments · 9 the spare ended it (memory or time). On 5 or 6 run it here, in at most two parts.
"""
import argparse, base64, fnmatch, hashlib, json, os, re, subprocess, sys, tarfile, time

HOME = os.path.expanduser('~')
SCRIPTS = os.path.dirname(os.path.abspath(__file__))
SSH = ['ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=4',
       '-o', 'LogLevel=ERROR', 'phoenix-spare']
# Never leaves this laptop, whatever names it (the first trial, 26 Dec 2026, would have carried .env.local: a script read it).
SECRET = re.compile(r'(^|/)(\.env[^/]*|[^/]*(credential|secret|password|token)[^/]*|id_(rsa|ed25519|ecdsa)[^/]*|[^/]*\.(pem|key|pfx|p12|kdbx))$', re.I)
# What a script may pull in by naming it; anything else is only reported, and --also sends it.
MEDIA = ('.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.bmp', '.tif', '.tiff', '.heic', '.avif', '.ttf', '.otf', '.ttc', '.mp4', '.mov',
         '.webm', '.mkv', '.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg', '.npy', '.npz', '.ass', '.srt', '.vtt', '.cube')
WIN_BAD = re.compile(r'[<>:"|?*\x00-\x1f]')

REMOTE = r'''
import base64, json, os, subprocess, sys, time
A = json.loads(base64.b64decode(sys.argv[1])); J = os.path.expanduser('~/phoenix/jobs'); D = os.path.join(J, A.get('job') or '_'); T = D + '/tree'
def sh(*a): return subprocess.run(a, capture_output=True, text=True)
def load(n, d=None):
    try: return json.load(open(D + '/' + n, encoding='utf8'))
    except Exception: return d
def save(n, v):
    with open(D + '/' + n + '.new', 'w', encoding='utf8') as f: json.dump(v, f, ensure_ascii=False)
    os.replace(D + '/' + n + '.new', D + '/' + n)
def mem(): return int(next(l for l in open('/proc/meminfo') if l.startswith('MemAvailable')).split()[1]) // 1024
def unit(): return 'phx-job-' + A['job']
def active(): return sh('systemctl', 'is-active', unit()).stdout.strip() in ('active', 'activating', 'deactivating', 'reloading')
def tests(): return sh('flock', '-n', os.path.expanduser('~/phoenix/test.lock'), 'true').returncode != 0
def disk(): s = os.statvfs(os.path.expanduser('~')); return s.f_bavail * s.f_frsize // 2**20
def walk():
    out = {}
    for b, ds, fs in os.walk(T):
        ds[:] = [d for d in ds if d != '__pycache__' and not os.path.islink(b + '/' + d)]
        for f in fs:
            p = b + '/' + f
            if os.path.islink(p): continue
            s = os.stat(p); out[os.path.relpath(p, T)] = [s.st_size, int(s.st_mtime)]
    return out
w = A['do']; r = {}
if w == 'state':
    units = [l.split()[0] for l in sh('systemctl', 'list-units', '--plain', '--no-legend', '--state=active', 'phx-job-*').stdout.splitlines() if l.strip()]
    r = dict(mem=mem(), disk=disk(), tests=tests(), units=units, active=bool(A.get('job')) and active(), last=load('last.json'))
elif w == 'manifest':
    os.makedirs(T, exist_ok=True); r = walk()
elif w == 'aside':
    for p in A['files']:
        q = D + '/aside/' + p; os.makedirs(os.path.dirname(q), exist_ok=True); os.replace(T + '/' + p, q)
elif w == 'start':
    cwd = T + '/' + A['cwd']; os.makedirs(cwd, exist_ok=True)
    for d in os.listdir(T):                       # "F:/..." in a script is then a path like any other, from where it runs
        l = cwd + '/' + d
        if len(d) == 2 and d[1] == ':' and not os.path.lexists(l): os.symlink(T + '/' + d, l)
    save('base.json', walk())
    save('last.json', dict(fetched=False, started=time.time(), root=A['root']))
    for n in ('exit', 'log'):
        if os.path.exists(D + '/' + n): os.replace(D + '/' + n, D + '/' + n + '.before')
    open(D + '/cmd.sh', 'w', encoding='utf8').write(A['cmd'] + '\n')
    open(D + '/run.sh', 'w', encoding='utf8').write("""export HOME=/home/phoenix PATH=/home/phoenix/phoenix/jobs/venv/bin:/usr/local/bin:/usr/bin:/bin LANG=C.UTF-8 PYTHONUTF8=1 PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
exec 9>/home/phoenix/phoenix/jobs/job.lock
flock -n 9 || { echo 'spare-job: waiting for another job to end'; flock 9; }
cd "$1" || exit 97
bash "$2/cmd.sh"; c=$?; echo $c > "$2/exit"; exit $c
""")
    high = max(A['need'], mem() - 700)
    p = sh('sudo', '-n', 'systemd-run', '--quiet', '--collect', '--unit=' + unit(), '--uid=phoenix', '--gid=phoenix',
           '-p', f'MemoryHigh={high}M', '-p', f'MemoryMax={high + 600}M', '-p', 'CPUWeight=20', '-p', 'IOWeight=20', '-p', 'Nice=10', '-p', 'OOMScoreAdjust=700',
           '-p', f"RuntimeMaxSec={A['max'] * 60}", '-p', f'StandardOutput=append:{D}/log', '-p', f'StandardError=append:{D}/log',
           'bash', D + '/run.sh', cwd, D)
    r = dict(ok=p.returncode == 0, err=p.stderr.strip()[-400:], high=high)
elif w == 'poll':
    a = active(); b = b''
    try:
        with open(D + '/log', 'rb') as f: f.seek(A['at']); b = f.read(200000)
    except FileNotFoundError: pass
    e = open(D + '/exit').read().strip() if os.path.exists(D + '/exit') else None
    m = sh('systemctl', 'show', unit(), '-p', 'MemoryCurrent', '--value').stdout.strip()
    r = dict(active=a, log=base64.b64encode(b).decode(), at=A['at'] + len(b), exit=e, mem=int(m) // 2**20 if m.isdigit() else 0)
elif w == 'results':
    base = load('base.json', {}); now = walk(); r = dict(files={p: v for p, v in now.items() if base.get(p) != v}, base={p: base.get(p) for p, v in now.items() if base.get(p) != v})
elif w == 'list':
    open(D + '/bring.txt', 'w', encoding='utf8').write('\0'.join(A['files']))
elif w == 'fetched':
    l = load('last.json', {}); l['fetched'] = True; save('last.json', l); save('base.json', walk())
sys.stdout.write(json.dumps(r))
'''


def say(*a):
    print('spare-job:', *a, flush=True)


def remote(do, tries=3, **kw):
    kw['do'] = do
    arg = base64.b64encode(json.dumps(kw).encode()).decode()
    src = REMOTE
    if len(arg) > 20000:                                   # a long file list does not fit a Windows command line
        src = f'import sys; sys.argv = ["x", {arg!r}]\n' + REMOTE
        arg = 'x'
    err = ''
    for i in range(tries):
        try:
            p = subprocess.run(SSH + ['python3', '-', arg], input=src.encode(), capture_output=True, timeout=120)
            if p.returncode == 0:
                return json.loads(p.stdout.decode('utf8') or '{}')
            err = p.stderr.decode('utf8', 'replace')[-600:]
            if p.returncode != 255:
                break                                      # the spare answered and the step itself failed
        except subprocess.TimeoutExpired:
            err = 'no answer in 120 s'
        time.sleep(5 * (i + 1))
    raise ConnectionError(err.strip() or 'no answer')


def drive_rel(path):
    """F:\\a\\b -> 'F:/a/b', the name the file has inside the spare's copy."""
    p = os.path.abspath(path).replace('\\', '/')
    return p[0].upper() + p[1:]


def skipped(rel, pats):
    return any(fnmatch.fnmatch(rel, q) or fnmatch.fnmatch(rel, q.rstrip('/') + '/*') for q in pats)


def walk_local(top, pats=()):
    top = os.path.abspath(top)
    for b, ds, fs in os.walk(top):
        ds[:] = [d for d in ds if d not in ('__pycache__', '.git', 'node_modules')
                 and not skipped(os.path.relpath(os.path.join(b, d), top).replace('\\', '/'), pats)]
        for f in fs:
            p = os.path.join(b, f)
            if not skipped(os.path.relpath(p, top).replace('\\', '/'), pats) and not SECRET.search(p.replace('\\', '/')):
                yield p


def named_in_scripts(root, files, cwd):
    """The files and fonts the scripts name by a full Windows path, so a job does not die on a missing logo or font."""
    send, warn, dirs, fonts = {}, set(), set(), set()
    rootl = drive_rel(root).lower() + '/'
    for p in files:
        if not p.lower().endswith(('.py', '.mjs', '.js', '.sh')) or os.path.getsize(p) > 2_000_000:
            continue
        if os.path.dirname(os.path.abspath(p)).lower() != os.path.abspath(cwd).lower() and os.path.abspath(p).count(os.sep) > os.path.abspath(root).count(os.sep) + 3:
            continue
        s = open(p, encoding='utf8', errors='replace').read()
        for m in re.findall(r'''['"`]([A-Za-z]:/[^'"`\n]*)['"`]''', s):
            q = m[0].upper() + m[1:]
            if (q.lower().rstrip('/') + '/').startswith(rootl):
                continue
            if SECRET.search(q):
                warn.add(f'{q} (a secret file never leaves this laptop)')
            elif os.path.isfile(m) and q.lower().endswith(MEDIA):
                send[q] = m
            elif os.path.isfile(m):
                warn.add(q)
            elif os.path.isdir(m):
                (dirs if 'font' in m.lower() else warn).add(q.rstrip('/'))
        for m in re.findall(r'''['"`]([A-Za-z]:\\[^'"`\n]+)['"`]''', s):
            if os.path.exists(m.replace('\\\\', '\\')):
                warn.add(f'{m} ({os.path.basename(p)}: write it with forward slashes)')
        fonts |= set(re.findall(r'''([\w][\w .\-]*\.(?:ttf|otf|ttc))''', s, re.I))
    places = ['C:/Windows/Fonts', os.path.join(HOME, 'AppData/Local/Microsoft/Windows/Fonts')]
    for f in fonts:
        f = f.strip()
        for d in list(dirs) + places:
            if os.path.isfile(os.path.join(d, f)):
                for t in (dirs or {'C:/Windows/Fonts'}):
                    send.setdefault(f'{t}/{f}', os.path.join(d, f))
                break
    return send, sorted(warn)


def stat2(p):
    s = os.stat(p)
    return [s.st_size, int(s.st_mtime)]


def push(job, want):
    """Makes the spare's copy equal to this one: sends what is new or changed, moves aside what is no longer here."""
    have = remote('manifest', job=job)
    todo = [(rel, p) for rel, p in want.items() if have.get(rel) != stat2(p)]
    gone = [r for r in have if r not in want]
    if gone:
        remote('aside', job=job, files=gone)
    size = sum(os.path.getsize(p) for _, p in todo)
    say(f'{len(want)} files, sending {len(todo)} ({size / 2**20:,.0f} MB)' + (f', {len(gone)} old ones moved aside there' if gone else ''))
    if not todo:
        return
    t = time.time()
    p = subprocess.Popen(SSH + [f'tar -xf - -C ~/phoenix/jobs/{job}/tree'], stdin=subprocess.PIPE)
    try:
        with tarfile.open(fileobj=p.stdin, mode='w|', format=tarfile.PAX_FORMAT, bufsize=1 << 20) as tar:
            for rel, src in todo:
                with open(src, 'rb') as f:
                    s = os.fstat(f.fileno())
                    ti = tarfile.TarInfo(rel)              # built by hand: gettarinfo would cut the drive letter off
                    ti.size, ti.mtime, ti.mode = s.st_size, int(s.st_mtime), 0o644
                    tar.addfile(ti, f)
        p.stdin.close()
    except OSError as e:
        p.kill()
        raise ConnectionError(f'the copy was cut off ({e})')
    if p.wait(timeout=300):
        raise ConnectionError(f'the copy ended with code {p.returncode}')
    say(f'sent in {time.time() - t:.0f} s')


def bring(job, root):
    r = remote('results', job=job)
    top = drive_rel(root) + '/'
    files = {k: v for k, v in r['files'].items() if k.startswith(top)}
    bad = [k for k in files if WIN_BAD.search(k[len(top):])]
    for k in bad:
        files.pop(k)
    beside = 0
    if files:
        remote('list', job=job, files=sorted(files))
        p = subprocess.Popen(SSH + [f'cd ~/phoenix/jobs/{job}/tree && tar --null -cf - -T ../bring.txt'], stdout=subprocess.PIPE)
        got = set()
        with tarfile.open(fileobj=p.stdout, mode='r|', bufsize=1 << 20) as tar:
            for m in tar:
                if not m.isfile() or m.name not in files:
                    continue
                to = os.path.join(root, *m.name[len(top):].split('/'))
                os.makedirs(os.path.dirname(to), exist_ok=True)
                if os.path.exists(to) and stat2(to) != r['base'].get(m.name) and stat2(to) != files[m.name]:
                    a, b = os.path.splitext(to)            # changed here since it was sent: never written over
                    to, beside = f'{a}.from-spare{b}', beside + 1
                src = tar.extractfile(m)
                with open(to + '.part', 'wb') as f:
                    while chunk := src.read(1 << 20):
                        f.write(chunk)
                if os.path.getsize(to + '.part') != m.size:
                    raise ConnectionError(f'{m.name} came back short')
                os.replace(to + '.part', to)
                os.utime(to, (m.mtime, m.mtime))
                got.add(m.name)
        if p.wait(timeout=120) or got != set(files):
            raise ConnectionError(f'{len(files) - len(got)} result(s) did not come home - run it again with --resume')
    remote('fetched', job=job)
    size = sum(v[0] for v in files.values())
    say(f'{len(files)} result file(s) home ({size / 2**20:,.1f} MB)' + (f', {beside} beside a file changed here meanwhile (.from-spare)' if beside else '')
        + (f', {len(bad)} left there: Windows refuses the name' if bad else ''))


def follow(job, root):
    at, peak, lost, t0, quiet = 0, 0, 0, time.time(), time.time()
    os.makedirs(os.path.join(HOME, '.claude/logs/spare-jobs'), exist_ok=True)
    logp = os.path.join(HOME, '.claude/logs/spare-jobs', f'{job}-{time.strftime("%m%d-%H%M%S")}.log')
    while True:
        try:
            s = remote('poll', job=job, at=at)
            lost = 0
        except ConnectionError as e:
            lost += 1
            if lost > 20:
                say(f'the spare stopped answering ({e}); the job goes on there - run the same command with --resume')
                return 6
            time.sleep(15)
            continue
        at, peak = s['at'], max(peak, s['mem'])
        b = base64.b64decode(s['log'])
        if b:
            quiet = time.time()
            with open(logp, 'ab') as f:
                f.write(b)
            lines = b.decode('utf8', 'replace').splitlines()
            if len(lines) > 12:
                print(f'  … {len(lines) - 12} more lines in {logp}')
            print('\n'.join('  ' + l[:300] for l in lines[-12:]), flush=True)
        elif time.time() - quiet > 300:
            quiet = time.time()
            say(f'still working, {(time.time() - t0) / 60:.0f} min, {s["mem"]} MB')
        if not s['active'] and not b:
            code = int(s['exit']) if s['exit'] is not None else 9
            say(f'the job ended with code {code} after {(time.time() - t0) / 60:.1f} min, using up to {peak} MB there'
                + (' - the spare ended it: memory limit or time' if s['exit'] is None else ''))
            bring(job, root)
            return code
        time.sleep(4)


def main():
    raw = sys.argv[1:]
    cmd = ' '.join(raw[raw.index('--') + 1:]) if '--' in raw else ''
    ap = argparse.ArgumentParser(add_help=True, description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--root'); ap.add_argument('--cwd', default='.')
    ap.add_argument('--skip', action='append', default=[]); ap.add_argument('--also', action='append', default=[])
    ap.add_argument('--arabic', action='store_true'); ap.add_argument('--need', type=int, default=1500); ap.add_argument('--wait-minutes', type=int, default=10)
    ap.add_argument('--max-minutes', type=int, default=240)
    ap.add_argument('--resume', action='store_true'); ap.add_argument('--status', action='store_true')
    a = ap.parse_args(raw[:raw.index('--')] if '--' in raw else raw)
    subprocess.run(['powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', os.path.join(SCRIPTS, 'spare-address.ps1')],
                   capture_output=True, timeout=90)        # finds the spare again when its address has moved
    if a.status:
        s = remote('state')
        say(f'{s["mem"]:,} MB of memory free, {s["disk"] // 1024} GB of disk free, tests running: {"yes" if s["tests"] else "no"}, jobs: {", ".join(s["units"]) or "none"}')
        return 0
    if not a.root or not os.path.isdir(a.root):
        say('give --root, the folder of the job'); return 8
    root = os.path.abspath(a.root)
    cwd = os.path.normpath(os.path.join(root, a.cwd))
    if not os.path.isdir(cwd) or not (cwd + os.sep).lower().startswith(root.lower() + os.sep):
        say(f'--cwd must be a folder inside the root: {a.cwd}'); return 8
    if len(root) < 6 or root.lower() == os.path.abspath(HOME).lower():
        say('that root is a whole drive or home folder; name the job folder itself'); return 8
    job = re.sub(r'[^a-z0-9]+', '-', os.path.basename(root).lower()).strip('-')[:30] or 'job'
    job += '-' + hashlib.sha1(root.lower().encode()).hexdigest()[:6]
    s = remote('state', job=job)
    if a.resume:
        if not s['last']:
            say('no job was ever sent from this folder'); return 8
        if s['last'].get('fetched') and not s['active']:
            say('the last job from this folder is already home'); return 0
        return follow(job, root)
    if not cmd:
        say('give the command after --'); return 8
    if s['active']:
        say('a job from this folder is still running there: --resume follows it'); return 7
    if s['last'] and not s['last'].get('fetched'):
        say('the last job from this folder never came home; bringing it first')
        bring(job, root)
    want = {drive_rel(p): p for p in walk_local(root, a.skip)}
    extra, warn = named_in_scripts(root, list(want.values()), cwd)
    want.update(extra)
    for x in a.also:
        if not os.path.exists(x):
            say(f'--also does not exist: {x}'); return 8
        if SECRET.search(x.replace('\\', '/')):
            say(f'a secret file never leaves this laptop: {x}'); return 8
        want.update({drive_rel(p): p for p in ([x] if os.path.isfile(x) else walk_local(x))})
    if extra:
        say('also sending, named in the scripts: ' + ', '.join(sorted(os.path.basename(k) for k in extra)))
    for w in warn:
        say(f'NOT sent, named in a script: {w}' + ('' if 'secret file' in w or 'slashes' in w else ' - add --also if the job reads it'))
    total = sum(os.path.getsize(p) for p in want.values()) // 2**20
    if total > s['disk'] - 5000:
        say(f'the folder is {total:,} MB and the spare has {s["disk"]:,} MB of disk free; --skip what the job does not need'); return 5
    push(job, want)
    end, told = time.time() + a.wait_minutes * 60, False
    while True:
        s = remote('state', job=job)
        if s['mem'] >= a.need and not s['tests']:
            break
        if time.time() > end:
            say(f'NO ROOM: {s["mem"]:,} MB free there, {a.need:,} wanted' + (', and a test run is using it' if s['tests'] else '') + '. Run it here, in at most two parts.')
            return 5
        if not told:
            say(f'waiting for room: {s["mem"]:,} MB free there, {a.need:,} wanted' + (', a test run is using it' if s['tests'] else ''))
            told = True
        time.sleep(20)
    r = remote('start', tries=1, job=job, cwd=drive_rel(cwd), cmd=('export PHX_RAQM=1\n' if a.arabic else '') + cmd, need=a.need, max=a.max_minutes, root=root)
    if not r['ok']:
        say('the spare refused to start it: ' + r['err']); return 6
    say(f'running on the spare, up to {r["high"]:,} MB')
    return follow(job, root)


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf8', errors='replace')
    try:
        sys.exit(main())
    except (ConnectionError, subprocess.TimeoutExpired) as e:
        say(f'THE SPARE DOES NOT ANSWER ({str(e)[:300]}). If it had started, --resume; else run it here, in at most two parts.')
        sys.exit(6)
