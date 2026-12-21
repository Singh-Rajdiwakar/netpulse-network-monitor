from ranking import rank
import json, os, re, secrets, time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal
import networkx as nx
import psycopg
from fastapi import FastAPI, Body, Depends, HTTPException, Query
from fastapi.responses import HTMLResponse
from fastapi.security import HTTPBasic, HTTPBearer
from pydantic import BaseModel, AwareDatetime, Field, ConfigDict
from main import analyze, dashboard

DSN = os.environ["DATABASE_URL"]
VIEW = os.environ["VIEW_KEY"]
WRITE = os.environ["INGEST_KEY"]
if min(len(VIEW), len(WRITE)) < 32 or VIEW == WRITE:
    raise RuntimeError("Provide two distinct long keys")
MODEL = json.loads(Path("model.json").read_text())
layout = json.loads(Path("topology.json").read_text())
graph = nx.DiGraph()
graph.add_nodes_from(layout["nodes"])
graph.add_edges_from(layout["edges"])
if (
    not nx.is_arborescence(graph)
    or set(graph) != set(layout["nodes"])
    or not all(re.fullmatch("[A-Za-z0-9_-]{1,48}", d) for d in graph)
):
    raise ValueError("Expected a named single-parent tree")


def connect():
    return psycopg.connect(DSN, connect_timeout=4, options="-c statement_timeout=6000")


@asynccontextmanager
async def lifespan(app):
    with connect() as db:
        raw = json.dumps(layout)
        db.execute(
            "INSERT INTO pulse_meta VALUES(1,%s::jsonb) ON CONFLICT DO NOTHING", (raw,)
        )
        if (
            db.execute("SELECT topology FROM pulse_meta WHERE id=1").fetchone()[0]
            != layout
        ):
            raise RuntimeError(
                "Topology changed. Use a new database or migrate history."
            )
    app.state.demo = dashboard()
    yield


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


def reader(auth=Depends(HTTPBasic())):
    if auth.username != "operator" or not secrets.compare_digest(
        auth.password.encode(), VIEW.encode()
    ):
        raise HTTPException(
            401, "Invalid credentials", headers={"WWW-Authenticate": "Basic"}
        )


def writer(auth=Depends(HTTPBearer())):
    if not secrets.compare_digest(auth.credentials.encode(), WRITE.encode()):
        raise HTTPException(403, "Invalid token")


@app.middleware("http")
async def headers(request, call_next):
    response = await call_next(request)
    response.headers.update(
        {
            "Cache-Control": "no-store",
            "X-Frame-Options": "DENY",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer",
        }
    )
    return response


@app.get("/ready")
def ready():
    with connect() as db:
        db.execute("SELECT device FROM pulse_events LIMIT 1")
    return {"ready": True}


from uuid import UUID


class Event(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID
    device: str = Field(max_length=48)
    observed: AwareDatetime
    status: Literal["UP", "DOWN"]


@app.post("/events", dependencies=[Depends(writer)])
def ingest(batch: list[Event] = Body(min_length=1, max_length=500)):
    now = datetime.now(timezone.utc)
    count = 0
    with connect() as db:
        for e in sorted(batch, key=lambda x: (x.device, x.observed)):
            if e.device not in graph or e.observed > now:
                raise HTTPException(422, "Unknown device or future timestamp")
            args = (e.id, e.device, e.observed, e.status == "DOWN")
            if db.execute(
                "INSERT INTO pulse_events VALUES (%s,%s,%s,%s) ON CONFLICT DO NOTHING",
                args,
            ).rowcount:
                count += 1
            elif not db.execute(
                "SELECT 1 FROM pulse_events WHERE id=%s AND device=%s AND observed=%s AND failed=%s",
                args,
            ).fetchone():
                raise HTTPException(409, "Conflicting event ID or device timestamp")
    return {"accepted": count, "duplicates": len(batch) - count}


# Reconstruct state using one pre-window observation plus all changes in the window.
SQL = """
WITH prior AS (
 SELECT DISTINCT ON(device) device,observed,failed FROM pulse_events
 WHERE observed < %(start)s ORDER BY device,observed DESC
), samples AS (
 SELECT * FROM prior UNION ALL
 SELECT device,observed,failed FROM pulse_events WHERE observed BETWEEN %(start)s AND %(end)s
), changes AS (
 SELECT *, lag(failed) OVER w AS prev, max(observed) OVER(PARTITION BY device) AS latest
 FROM samples WINDOW w AS (PARTITION BY device ORDER BY observed)
), spans AS (
 SELECT *, lead(observed) OVER(PARTITION BY device ORDER BY observed) AS recovery
 FROM changes WHERE failed IS DISTINCT FROM prev
)
SELECT device,observed,failed,recovery,latest FROM spans WHERE failed OR recovery IS NULL
ORDER BY observed DESC,device
"""


@app.get("/snapshot", dependencies=[Depends(reader)])
def snapshot(at: int | None = Query(None, ge=0, le=4102444800)):
    end = min(time.time(), at) if at is not None else time.time()
    start = end - 86400
    with connect() as db:
        rows = db.execute(
            SQL,
            dict(
                start=datetime.fromtimestamp(start, timezone.utc),
                end=datetime.fromtimestamp(end, timezone.utc),
            ),
        ).fetchall()
        active = {}
        known = {}
        outages = []
        for device, observed, failed, recovery, latest in rows:
            known[device] = latest.timestamp()
            if not failed:
                continue
            since = observed.timestamp()
            if not recovery:
                # Prior observations can be repeated heartbeats. Recover the actual start.
                if since < start:
                    since = (
                        db.execute(
                            """SELECT min(observed) FROM pulse_events WHERE device=%s AND observed<=%s
                    AND observed>coalesce((SELECT max(observed) FROM pulse_events WHERE device=%s AND NOT failed AND observed<=%s),'-infinity')""",
                            (device, observed, device, observed),
                        )
                        .fetchone()[0]
                        .timestamp()
                    )
                active[device] = since
            until = recovery.timestamp() if recovery else end
            outages.append(
                dict(
                    device=device,
                    start=max(start, since),
                    seconds=until - max(start, since),
                    open=recovery is None,
                )
            )
    totals = {}
    for o in outages:
        totals[o["device"]] = totals.get(o["device"], 0) + o["seconds"]
    return dict(
        by_device=totals,
        ml=rank(graph, active, MODEL)[:5],
        at=end,
        layout=layout,
        known=known,
        active=active,
        outages=outages[:100],
        seconds=round(sum(x["seconds"] for x in outages)),
        count=len(outages),
        **analyze(active, end, graph),
    )


@app.get("/", dependencies=[Depends(reader)], response_class=HTMLResponse)
def home():
    return Path("live.html").read_text()


@app.get("/demo", dependencies=[Depends(reader)], response_class=HTMLResponse)
def demo():
    return app.state.demo
