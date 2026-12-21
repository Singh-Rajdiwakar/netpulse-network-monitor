import os, sqlite3, json, math
from pathlib import Path
from datetime import date, timedelta
import networkx as nx
import pandas as pd
from fastapi import FastAPI, HTTPException
from fastapi.responses import HTMLResponse
from plotly.offline import get_plotlyjs

app = FastAPI(title="NetPulse AI")
graph = nx.DiGraph()
positions = {"Core": [0, 0]}


def add(parent, name, radius, angle):
    graph.add_edge(parent, name)
    a = math.radians(angle)
    positions[name] = [radius * math.cos(a), radius * math.sin(a)]


routers = ["Router-07", "Router-12", "Router-03"]
for i, r in enumerate(routers):
    angle = 120 * i
    add("Core", r, 82, angle)
    for j in range(4):
        s = f"SW-{4 * i + j + 1:02}"
        a = angle + (j - 1.5) * 29
        add(r, s, 149, a)
        n = 7 + int(i == 0 and j < 2) - int(i == 2 and j >= 2)
        for k in range(n):
            add(s, f"Host-{len(graph):02}", 226, a + (k - (n - 1) / 2) * 3.5)


def analyze(events, t, graph=graph):
    down = {d: v for d, v in events.items() if v <= t}
    groups = []
    pending = set(down)
    for d in nx.topological_sort(graph):
        if d not in pending:
            continue
        subtree = nx.descendants(graph, d)
        impacted = sorted(x for x in subtree & pending if 0 <= down[x] - down[d] <= 60)
        pending.difference_update([d, *impacted])
        # Topology coverage plus temporal correlation within a minute
        score = round(
            80 * len(impacted) / max(1, len(subtree))
            + 20
            * sum(1 - (down[x] - down[d]) / 60 for x in impacted)
            / max(1, len(impacted))
        )
        groups.append(dict(root=d, affected=impacted, score=score))
    return dict(
        total=len(graph),
        down=list(down),
        groups=sorted(groups, key=lambda g: -len(g["affected"])),
    )


@app.post("/analyze")
def correlate(events: dict[str, int]):
    if any(d not in graph or v < 0 for d, v in events.items()):
        raise HTTPException(422, "Use known devices and nonnegative seconds")
    return analyze(events, max(events.values(), default=0))


def dashboard():
    db = sqlite3.connect(":memory:")
    with db:
        c = db.cursor()
        c.execute(
            "CREATE TABLE IF NOT EXISTS incidents (day TEXT PRIMARY KEY, origin TEXT, minutes INTEGER)"
        )
        p = "?"
        for i, m in enumerate([18, 6, 24, 12, 31, 9, 16, 4, 23, 11, 7, 19, 13, 28]):
            c.execute(
                f"INSERT INTO incidents VALUES ({p},{p},{p}) ON CONFLICT(day) DO NOTHING",
                (str(date.today() - timedelta(days=14 - i)), routers[(i + 2) % 3], m),
            )
        c.execute("SELECT * FROM incidents ORDER BY day DESC LIMIT 14")
        df = pd.DataFrame(c.fetchall(), columns=["day", "origin", "minutes"])
    db.close()
    scenarios = []
    for r in routers + ["SW-02"]:
        events = {
            d: 0 if d == r else 6 if depth == 1 else 20 + int(d[-2:]) % 15
            for d, depth in nx.single_source_shortest_path_length(graph, r).items()
        }
        scenarios.append([analyze(events, t) for t in range(36)])
    data = dict(
        nodes=positions,
        edges=list(graph.edges),
        frames=scenarios,
        history=df.iloc[::-1].to_dict("list"),
        total=int(df.minutes.sum()),
    )
    return (
        Path(__file__)
        .with_name("index.html")
        .read_text(encoding="utf8")
        .replace("/*DATA*/", json.dumps(data))
        .replace("/*PLOT*/", get_plotlyjs())
    )


@app.get("/", response_class=HTMLResponse)
def home():
    return dashboard()


if __name__ == "__main__":
    Path("NetPulse.html").write_text(dashboard(), encoding="utf8")
