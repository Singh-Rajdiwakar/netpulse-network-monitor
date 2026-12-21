"""Optional console extension. Keeps the legacy service and simulator isolated."""

import asyncio
import contextlib
import ipaddress
import logging
import os
import time
from pathlib import Path
from typing import Literal

import networkx as nx
from collector import poll
from fastapi import Depends, Header, HTTPException, Request
from fastapi.responses import HTMLResponse
from main import analyze
from probe import echo
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field
from pysnmp.hlapi.v3arch.asyncio import SnmpEngine
from ranking import rank
from service import MODEL, app, connect, reader

log = logging.getLogger("uvicorn.error")
networks = [
    ipaddress.ip_network(s) for s in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")
]


class Device(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$")
    site: str = Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9 _-]{0,39}$")
    ip: str
    kind: Literal["Router", "Switch", "Laptop", "Server", "Gateway", "Access point"]
    parent: str = ""
    method: Literal["Ping", "SNMPv3"]
    user: str = Field(default="", pattern=r"^[A-Za-z0-9._-]{0,32}$")
    credential: str = Field(default="", pattern=r"^[A-Z0-9_]{0,24}$")
    authorized: Literal[True]


def validate(item):
    try:
        addr = ipaddress.IPv4Address(item.ip)
    except ValueError:
        raise HTTPException(422, "Enter a valid IPv4 address.")
    if not any(addr in n for n in networks) or int(addr) % 256 in (0, 255):
        raise HTTPException(422, "Use a private IPv4 host address ending in 1–254.")
    if item.method == "SNMPv3" and (
        not item.user
        or not item.credential
        or not all(
            len(os.getenv(item.credential + s, "")) >= 8 for s in ("_AUTH", "_PRIV")
        )
    ):
        raise HTTPException(
            422, "Configure this SNMPv3 profile in snmp.env and restart first."
        )


def inventory(db):
    return [
        {**r["config"], **{k: v for k, v in r.items() if k != "config"}}
        for r in db.cursor(row_factory=dict_row).execute(
            "SELECT * FROM monitors WHERE NOT retired ORDER BY name"
        )
    ]


def tree(devices):
    g = nx.DiGraph()
    g.add_nodes_from(d["name"] for d in devices)
    for d in devices:
        if d["parent"]:
            if d["parent"] not in g:
                raise HTTPException(422, "Select an existing upstream device.")
            g.add_edge(d["parent"], d["name"])
    if not nx.is_directed_acyclic_graph(g):
        raise HTTPException(422, "This upstream link would create a cycle.")
    return g


def guard(request: Request, x_pulse: str = Header(default="")):
    if (
        x_pulse != "console"
        or request.headers.get("sec-fetch-site", "same-origin") != "same-origin"
    ):
        raise HTTPException(403, "Use the local console.")


def record(db, name, site, state, reason, stamp):
    db.execute(
        "INSERT INTO transitions(device,site,state,reason,stamp) VALUES(%s,%s,%s,%s,%s)",
        (name, site, state, reason, stamp),
    )


@app.post("/console/inventory", dependencies=[Depends(reader), Depends(guard)])
def save(device: Device, revision: int = 0):
    validate(device)
    if device.site.strip() != device.site:
        raise HTTPException(422, "Remove spaces around location.")
    item = device.model_dump(exclude={"authorized"})
    with connect() as db:
        db.execute("SELECT pg_advisory_xact_lock(13821)")
        # The transaction lock above serializes edits, including parent changes.
        current = db.execute(
            "SELECT revision FROM monitors WHERE name=%s AND NOT retired",
            (device.name,),
        ).fetchone()
        if (current[0] if current else 0) != revision:
            raise HTTPException(
                409, "Name already in use or device changed. Refresh and retry."
            )
        if db.execute(
            "SELECT 1 FROM monitors WHERE NOT retired AND config->>'ip'=%s AND name<>%s",
            (device.ip, device.name),
        ).fetchone():
            raise HTTPException(409, "This address is already monitored.")
        # Walk only the proposed upstream chain, independent of the size of the inventory.
        if device.parent:
            found, cycle = db.execute(
                """WITH RECURSIVE ancestors(name,parent) AS (
                  SELECT name,config->>'parent' FROM monitors WHERE name=%s AND NOT retired
                  UNION
                  SELECT m.name,m.config->>'parent' FROM monitors m
                  JOIN ancestors a ON m.name=a.parent WHERE NOT m.retired
                ) SELECT count(*),bool_or(name=%s) FROM ancestors""",
                (device.parent, device.name),
            ).fetchone()
            if not found:
                raise HTTPException(422, "Select an existing upstream device.")
            if cycle:
                raise HTTPException(422, "This upstream link would create a cycle.")
        if not current:
            if not db.execute(
                "INSERT INTO monitors(name,config) VALUES(%s,%s) ON CONFLICT DO NOTHING",
                (device.name, Jsonb(item)),
            ).rowcount:
                raise HTTPException(
                    409, "A retired device used this name. Choose a new name."
                )
        else:
            db.execute(
                """UPDATE monitors SET config=%s,revision=revision+1,state='Unknown',
            checked=NULL,misses=0,latency=NULL,fault=NULL,changed=NULL WHERE name=%s""",
                (Jsonb(item), device.name),
            )
        record(
            db,
            device.name,
            device.site,
            "Unknown",
            "Edited" if current else "Added",
            time.time(),
        )
    return {"saved": device.name}


@app.delete("/console/inventory/{name}", dependencies=[Depends(reader), Depends(guard)])
def retire(name: str, revision: int):
    with connect() as db:
        db.execute("SELECT pg_advisory_xact_lock(13821)")
        if db.execute(
            "SELECT 1 FROM monitors WHERE NOT retired AND config->>'parent'=%s LIMIT 1",
            (name,),
        ).fetchone():
            raise HTTPException(
                409, "Move downstream devices before retiring this one."
            )
        row = db.execute(
            "UPDATE monitors SET retired=true,revision=revision+1 WHERE name=%s AND revision=%s AND NOT retired RETURNING config",
            (name, revision),
        ).fetchone()
        if not row:
            raise HTTPException(409, "Inventory changed. Refresh first.")
        record(db, name, row[0]["site"], "Retired", "Monitoring stopped", time.time())
    return {"retired": name}


def apply_results(results):
    with connect() as db:
        ts = time.time()
        for d, outcome, latency in sorted(results, key=lambda row: row[0]["name"]):
            row = db.execute(
                "SELECT state,misses FROM monitors WHERE name=%s AND revision=%s AND NOT retired FOR UPDATE",
                (d["name"], d["revision"]),
            ).fetchone()
            if not row:
                continue
            old, misses = row
            misses = misses + 1 if outcome == "TIMEOUT" else 0
            fault = None
            if outcome == "UP":
                state = "Up"
            elif outcome == "TIMEOUT":
                state = "Down" if misses >= 3 else old
                fault = "No reply" if misses >= 3 else f"Missed {misses} of 3"
            else:
                state, fault = "Unknown", outcome
            if old != state:
                record(
                    db,
                    d["name"],
                    d["site"],
                    state,
                    fault or ("Recovered" if old == "Down" else "Reachable"),
                    ts,
                )
            db.execute(
                """UPDATE monitors SET checked=%s,latency=%s,misses=%s,fault=%s,state=%s,
            changed=CASE WHEN state<>%s THEN %s ELSE changed END WHERE name=%s""",
                (ts, latency, misses, fault, state, state, ts, d["name"]),
            )


def read_devices():
    with connect() as db:
        return inventory(db)


def monitor_batch(after, end, size=48):
    """Read an ordered chunk without holding a connection during network I/O."""
    with connect() as db:
        if end is None:
            end = db.execute(
                "SELECT max(name) FROM monitors WHERE NOT retired"
            ).fetchone()[0]
        if not end:
            return [], end
        rows = db.execute(
            """SELECT name,config,revision FROM monitors WHERE NOT retired
               AND name>%s AND name<=%s ORDER BY name LIMIT %s""",
            (after, end, size),
        ).fetchall()
        return [dict(cfg, name=name, revision=rev) for name, cfg, rev in rows], end


async def watch():
    engine = SnmpEngine()
    devices = []
    limit = asyncio.Semaphore(12)

    async def check(d):
        async with limit:
            start = time.monotonic()
            try:
                outcome = await (
                    poll(engine, d)
                    if d["method"] == "SNMPv3"
                    else asyncio.to_thread(echo, d["ip"])
                )
            except PermissionError:
                outcome = "Ping permission denied"
            except OSError:
                outcome = "Collector network error"
            except Exception:  # noqa: BLE001 - isolate each untrusted device response
                outcome = (
                    "Check SNMP profile"
                    if d["method"] == "SNMPv3"
                    else "Collector error"
                )
            latency = (
                round(1000 * (time.monotonic() - start), 2) if outcome == "UP" else None
            )
            return (d, outcome, latency)

    try:
        while True:
            try:
                after, end = "", None
                devices = []
                while True:
                    batch, end = await asyncio.to_thread(monitor_batch, after, end)
                    if not batch:
                        break
                    devices = batch
                    results = await asyncio.gather(*(check(d) for d in batch))
                    await asyncio.to_thread(apply_results, results)
                    after = batch[-1]["name"]
                    if after == end:
                        break
            except Exception:
                log.exception("Monitoring round failed")
            await asyncio.sleep(12 if devices else 3)
    finally:
        engine.close_dispatcher()


legacy = app.router.lifespan_context


@contextlib.asynccontextmanager
async def runtime(server):
    async with legacy(server):
        read_devices()
        task = asyncio.create_task(watch())
        try:
            yield
        finally:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task


app.router.lifespan_context = runtime


@app.get("/console/data", dependencies=[Depends(reader)])
def data(hours: int = 24, site: str = ""):
    if hours not in (1, 24, 168, 720):
        raise HTTPException(422, "Unsupported window")
    now = time.time()
    begin = now - hours * 3600
    with connect() as db:
        db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        all_devices = inventory(db)
        rows = (
            db.cursor(row_factory=dict_row)
            .execute(
                """WITH history AS (
        SELECT *,lead(stamp) OVER (PARTITION BY device ORDER BY seq) AS ended,
         lead(state) OVER (PARTITION BY device ORDER BY seq) AS next_state FROM transitions)
        SELECT * FROM history WHERE (stamp>=%s OR coalesce(ended,%s)>%s)
        ORDER BY seq DESC""",
                (begin, now, begin),
            )
            .fetchall()
        )
    devices = [d for d in all_devices if not site or d["site"] == site]
    names = {d["name"] for d in devices}
    parents = [d["name"] for d in all_devices]
    for d in devices:
        if d["checked"] and now - d["checked"] > 180:
            d.update(state="Unknown", fault="Stale collector", latency=None)
        d["upstream"] = d["parent"]
        if d["parent"] not in names:
            d["parent"] = ""
    g = tree(devices)
    active = {d["name"]: d["changed"] for d in devices if d["state"] == "Down"}
    events = [r for r in rows if not site or r["site"] == site]
    outages = [
        {
            "device": r["device"],
            "site": r["site"],
            "start": r["stamp"],
            "end": r["ended"],
            "recovered": r["next_state"] == "Up",
            "seconds": max(0, (r["ended"] or now) - max(begin, r["stamp"])),
        }
        for r in events
        if r["state"] == "Down"
    ]
    return {
        "devices": devices,
        "parents": parents,
        "sites": sorted({r["site"] for r in rows} | {d["site"] for d in all_devices}),
        "events": [r for r in events if r["stamp"] >= begin][:250],
        # State spans allow the UI to distinguish an unobserved period from uptime.
        "spans": [
            [r["device"], r["state"], max(begin, r["stamp"]), r["ended"] or now]
            for r in events
            if r["state"] != "Retired"
        ],
        "outages": outages,
        "at": now,
        "hours": hours,
        "groups": analyze(active, now, g)["groups"],
        "ml": rank(g, active, MODEL)[:5],
    }


@app.get("/console", dependencies=[Depends(reader)], response_class=HTMLResponse)
def console():
    return Path("console.html").read_text(encoding="utf8")
