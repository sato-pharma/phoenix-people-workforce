"""Teaches the pharmacy register's checker from pairs that were read one by one (docs/pharmacy-register-witnesses.md).

    python scripts/pharmacy-register/train-pair-checker.py <rows.json> [src/lib/pharmacy-register/pair-checker-model.json]

<rows.json> comes from pair-checker-rows.ts. With one argument it only reports. Every figure it prints is for bricks the
trees had not seen: five rounds, each leaving out a fifth of the bricks. Needs scikit-learn (free, BSD).
"""
import json
import sys

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.model_selection import GroupKFold, cross_val_predict

rows = json.load(open(sys.argv[1], encoding="utf-8"))
X = np.array([row["features"] for row in rows], float)
y = np.array([1 if row["one"] else 0 for row in rows])
bricks = np.array([row["brickId"] for row in rows])


def trees():
    return HistGradientBoostingClassifier(max_iter=140, learning_rate=0.06, max_leaf_nodes=16, min_samples_leaf=25, l2_regularization=2, random_state=0)


chance = cross_val_predict(trees(), X, y, groups=bricks, cv=GroupKFold(5), method="predict_proba")[:, 1]
print(f"{len(y)} pairs read, {y.sum()} of them one pharmacy")
for limit in (0.9, 0.95, 0.97, 0.98):
    said = chance >= limit
    print(f'"one pharmacy" from {limit}: {said.sum()} pairs, the reading agrees with {y[said].mean():.1%}')
for limit in (0.05, 0.1, 0.15):
    said = chance <= limit
    print(f'"not proven" to {limit}: {said.sum()} pairs, the reading agrees with {1 - y[said].mean():.1%}')

if len(sys.argv) > 2:
    taught = trees().fit(X, y)
    out = []
    for (tree,) in taught._predictors:
        nodes = tree.nodes
        out.append([
            [-1, float(f"{node['value']:.6g}")] if node["is_leaf"] else [int(node["feature_idx"]), float(node["num_threshold"]), int(node["left"]), int(node["right"])]
            for node in nodes
        ])
    start = float(np.ravel(taught._baseline_prediction)[0])
    with open(sys.argv[2], "w", encoding="utf-8", newline="\n") as file:
        file.write('{"start":%r,"features":%d,"pairsRead":%d,"trees":[\n' % (start, X.shape[1], len(y)) + ",\n".join(json.dumps(tree, separators=(",", ":")) for tree in out) + "\n]}\n")
    json.dump(taught.predict_proba(X)[:200, 1].tolist(), open(sys.argv[1] + ".check.json", "w"))
    print("written", sys.argv[2])
