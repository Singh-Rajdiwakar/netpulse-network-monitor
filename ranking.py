import networkx as nx
import json, random, math
from pathlib import Path


def features(g, failed, d):
    affected = nx.descendants(g, d)
    hits = affected & failed.keys()
    return [
        1,
        len(hits) / max(1, len(affected)),
        len(hits) / len(failed),
        min(1, (failed[d] - min(failed.values())) / 60),
        float(any(parent in failed for parent in g.predecessors(d))),
    ]


def score(w, x):
    return 1 / (1 + math.exp(-sum(a * b for a, b in zip(w, x))))


def rank(g, failed, model):
    return sorted(
        [
            dict(
                device=d,
                score=round(score(model["weights"], features(g, failed, d)), 5),
            )
            for d in failed
        ],
        key=lambda x: -x["score"],
    )


if __name__ == "__main__":
    from main import graph as g

    rng = random.Random(754)

    def sample():
        root = rng.choice(
            [d for d in g if g.out_degree(d)] if rng.random() < 0.8 else list(g)
        )
        failed = {root: rng.randint(0, 15)}
        for d in sorted(nx.descendants(g, root)):
            if rng.random() < 0.8:
                failed[d] = rng.randint(5, 65)
        for d in rng.sample(list(g), rng.randint(0, 5)):
            failed.setdefault(d, rng.randint(0, 90))
        return failed, root

    w = [0.0] * 5
    for _ in range(3000):
        failed, root = sample()
        for d in rng.sample(list(failed), len(failed)):
            x = features(g, failed, d)
            error = (d == root) - score(w, x)
            w = [a + 0.035 * (error * b - 0.0005 * a) for a, b in zip(w, x)]
    model = dict(weights=w, seed=754, training_incidents=3000, holdout=600)
    test = [sample() for _ in range(600)]
    model["correct"] = sum(rank(g, f, model)[0]["device"] == root for f, root in test)
    model["earliest_correct"] = sum(min(f, key=f.get) == root for f, root in test)
    Path("model.json").write_text(json.dumps(model, indent=2))
    print(model)
