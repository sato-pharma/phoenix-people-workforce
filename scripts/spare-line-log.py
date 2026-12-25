#!/usr/bin/env python3
"""Phoenix: the home internet drop log. Runs ON THE SPARE LAPTOP (owner, 2026-12-25: "Log the drops", proof for WE).

Installed as /usr/local/lib/phoenix-line-log.py, service phoenix-line-log. Data: /var/lib/phoenix-line (nothing is ever deleted).
Read it:  ssh phoenix-spare phoenix-line-report [days]        Off:  ssh phoenix-spare "sudo systemctl disable --now phoenix-line-log"

Every 20 seconds it asks the home router and two internet addresses for 10 replies each. A round is BAD when the router
answers and a quarter or more of the internet replies are missing, so trouble with the Wi-Fi inside the house is never
counted against WE. Two bad rounds in a row open a drop, three good ones in a row close it. The spare follows the main
laptop's Wi-Fi, so it can leave home in the middle of a drop: the log then says so and never invents an end.
"""
import json, os, re, signal, subprocess, sys, time
from datetime import datetime

DIR = os.environ.get("LINE_DIR", "/var/lib/phoenix-line")
TARGETS = os.environ.get("LINE_TARGETS", "1.1.1.1 8.8.8.8").split()
HOME_WIFI, HOME_ROUTER = "WE05FB65", "192.168.1.1"
EVERY, PINGS = 20, 10
BAD_SHARE, ROUTER_LOST_MAX, OPEN_AFTER, CLOSE_AFTER, GONE_AFTER, ROW_EVERY = 0.25, 2, 2, 3, 300, 600


def classify(m):
    if not m["home"]:
        return "away"
    if m["rs"] - m["rg"] > ROUTER_LOST_MAX:
        return "house"
    return "bad" if m["got"] <= m["sent"] * (1 - BAD_SHARE) else "good"


class Log:
    def __init__(self, folder):
        self.dir, self.first, self.pending, self.drop, self.row = folder, None, [], None, None
        os.makedirs(folder, exist_ok=True)
        self.open_file = os.path.join(folder, "open-drop.json")
        if os.path.exists(self.open_file):  # the spare went off in the middle of a drop
            with open(self.open_file) as f:
                self.drop = json.load(f)
            self.close(self.drop["last_bad"], "the spare restarted, so the end was not seen")

    def write(self, name, x):
        with open(os.path.join(self.dir, name), "a") as f:
            f.write(json.dumps(x) + "\n")

    def add(self, m, t):
        d, lost = self.drop, 1 - m["got"] / m["sent"]
        d["rounds"] += 1
        d["last_bad"] = t
        d["worst"] = max(d["worst"], lost)
        for k in ("sent", "got", "rs", "rg", "ws", "wg"):
            d[k] += m.get(k, 0)
        d["we"] = m.get("we") or d["we"]

    def close(self, end, how):
        d = self.drop
        d.update(end=end, how=how)
        self.write("drops.jsonl", d)
        self.drop = None
        if os.path.exists(self.open_file):
            os.remove(self.open_file)

    def flush(self):
        if self.row:
            self.write("watch.jsonl", self.row)
            self.row = None

    def step(self, t, m):
        k = classify(m)
        if not self.row:
            self.row = dict(t=t, good=0, bad=0, house=0, away=0, sent=0, got=0)
        self.row[k] += 1
        if k in ("good", "bad"):
            self.row["sent"] += m["sent"]
            self.row["got"] += m["got"]
        if t - self.row["t"] >= ROW_EVERY - EVERY:
            self.flush()

        if not self.drop:
            if k != "bad":
                self.pending = []
                return k
            self.pending.append((t, m))
            if len(self.pending) >= OPEN_AFTER:
                self.drop = dict(start=self.pending[0][0], last_bad=t, rounds=0, worst=0, sent=0, got=0, rs=0, rg=0, ws=0, wg=0, we="")
                self.good, self.good_at, self.gone_at = 0, None, None
                for pt, pm in self.pending:
                    self.add(pm, pt)
                self.pending = []
        elif k == "bad":
            self.good, self.gone_at = 0, None
            self.add(m, t)
        elif k == "good":
            self.gone_at = None
            if self.good == 0:
                self.good_at = t
            self.good += 1
            if self.good >= CLOSE_AFTER:
                self.close(self.good_at, "came back")
        else:
            self.good = 0
            self.gone_at = self.gone_at or t
            if t - self.gone_at >= GONE_AFTER:
                why = "the spare left the home Wi-Fi" if k == "away" else "the router stopped answering"
                self.close(self.gone_at, why + ", so the end was not seen")
        if self.drop:
            with open(self.open_file + ".new", "w") as f:
                json.dump(self.drop, f)
            os.replace(self.open_file + ".new", self.open_file)
        return k


def out(cmd):
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=20).stdout
    except (subprocess.TimeoutExpired, OSError):
        return ""


def measure():
    wifi = re.search(r"^\s*SSID: (.+)$", "".join(out(["iw", "dev", w, "link"]) for w in os.listdir("/sys/class/net") if w.startswith("wl")), re.M)
    route = re.search(r"default via (\S+)", out(["ip", "-4", "route", "show", "default"]))
    if not (wifi and wifi[1].startswith(HOME_WIFI) and route and route[1] == HOME_ROUTER):
        return dict(home=False)
    ask = lambda *a: subprocess.Popen(["ping", "-n", "-c", str(PINGS), "-i", "0.5", "-W", "1", *a], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    jobs = [ask(HOME_ROUTER)] + [ask(x) for x in TARGETS] + [ask("-t", "2", TARGETS[-1])]
    text = [j.communicate()[0] for j in jobs]
    seen = [len(set(re.findall(r"icmp_seq=(\d+) ttl=", x))) for x in text]
    we = re.findall(r"From (\S+) icmp_seq=(\d+) Time to live", text[-1])
    return dict(home=True, rs=PINGS, rg=seen[0], sent=PINGS * len(TARGETS), got=sum(seen[1:-1]),
                ws=PINGS, wg=len({s for _, s in we}), we=we[0][0] if we else "")


def watch():
    log = Log(DIR)

    def leave(*_):
        log.flush()
        if log.drop:
            log.close(log.drop["last_bad"], "the recorder was stopped, so the end was not seen")
        sys.exit(0)

    signal.signal(signal.SIGTERM, leave)
    signal.signal(signal.SIGINT, leave)
    while True:
        began = time.time()
        log.step(int(began), measure())
        time.sleep(max(1, EVERY - (time.time() - began)))


def rows(name):
    try:
        with open(os.path.join(DIR, name)) as f:
            return [json.loads(x) for x in f if x.strip()]
    except FileNotFoundError:
        return []


def span(s):
    s = int(s)
    return f"{s} seconds" if s < 60 else f"{s // 60} min" if s < 3600 else f"{s // 3600} h {s % 3600 // 60:02d} min"


def report(days):
    since = time.time() - days * 86400
    at = lambda t: datetime.fromtimestamp(t).strftime("%a %d %b %H:%M")
    w, drops = [x for x in rows("watch.jsonl") if x["t"] >= since], [x for x in rows("drops.jsonl") if x["start"] >= since]
    if os.path.exists(os.path.join(DIR, "open-drop.json")):
        d = rows("open-drop.json")[0]
        drops.append(dict(d, end=d["last_bad"], how="STILL GOING"))
    if not w and not drops:
        print("Nothing recorded yet (the first line is written after 10 minutes).")
        return
    n = {k: sum(x[k] for x in w) for k in ("good", "bad", "house", "away", "sent", "got")}
    print(f"Home internet, {at(min([x['t'] for x in w] + [d['start'] for d in drops]))} to {at(time.time())} (Cairo)")
    print(f"Watched {span((n['good'] + n['bad']) * EVERY)}. Not counted: {span(n['house'] * EVERY)} the router or Wi-Fi did not answer, {span(n['away'] * EVERY)} away from home.")
    if n["sent"]:
        print(f"Replies from the internet: {n['got']} of {n['sent']}, {100 * (1 - n['got'] / n['sent']):.1f}% lost.")
    print(f"Drops: {len(drops)}, {span(sum(d['end'] - d['start'] for d in drops))} in all.")
    for d in drops:
        we = f", WE's first equipment {d['wg']} of {d['ws']}" if d["ws"] else ""
        print(f"  {at(d['start'])} to {at(d['end'])[-5:]}  {span(d['end'] - d['start'])}  lost {100 * (1 - d['got'] / d['sent']):.0f}% (worst {100 * d['worst']:.0f}%); "
              f"home router answered {d['rg']} of {d['rs']}{we}; {d['how']}")


if __name__ == "__main__":
    what = sys.argv[1] if len(sys.argv) > 1 else "report"
    if what == "watch":
        watch()
    elif what == "measure":
        print(json.dumps(measure()))
    else:
        report(float(sys.argv[2]) if len(sys.argv) > 2 else 30)
