from state import build
d, out, seat, cust = build("live.json"); reps = {s["seatId"] for s in d["seats"] if s["rep"]}; ck = {c["key"]: c for c in d["cands"]}
for x in sorted([x for x in out if x["seat"] in reps and x["state"] == "code-missing"], key=lambda x: -x["months"]): print(seat[x["seat"]]["rep"], "|", x["s"]["codes"][0]["name"], [(c["d"], c["k"], c["address"]) for c in x["s"]["codes"]], {k: round(v) for k, v in x["net"].items()}, "m", x["months"], "| twin", x["twin"][1], x["twin"][2], "m", x["twin"][3], "codes", ck[x["twin"][0]]["pairs"][:6], "customers", len(x["twinheld"]))
