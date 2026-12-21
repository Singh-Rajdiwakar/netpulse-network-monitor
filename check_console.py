"""Disposable PostgreSQL integration suite. No network probes or retained observations."""

import os
import uuid
from contextlib import contextmanager
from unittest.mock import patch

from fastapi.testclient import TestClient

import combined as m


def run():
    if os.getenv("TEST_DISPOSABLE") != "yes":
        raise SystemExit("Use a disposable database with TEST_DISPOSABLE=yes.")
    # No lifespan in this test. All connections share the outer transaction.
    with m.connect() as db:

        class Rollback(Exception):
            pass

        @contextmanager
        def reuse():
            with db.transaction():
                yield db

        try:
            with db.transaction(), patch.object(m, "connect", reuse):
                c = TestClient(m.app)
                # Each request gets its own savepoint. Avoid SET TRANSACTION in nested tests.
                assert c.get("/console/data").status_code == 401
                c.auth = ("operator", os.environ["VIEW_KEY"])
                ep = "/console/inventory"
                assert c.post(ep, json={}).status_code == 403
                c.headers["X-Pulse"] = "console"
                key = uuid.uuid4().hex[:6]
                root = "Z" + key
                leaf = "A" + key

                def item(name, addr="10.20.0.1", parent=""):
                    return {
                        "ip": addr,
                        "site": key,
                        "kind": "Router",
                        "name": name,
                        "method": "Ping",
                        "authorized": True,
                        "parent": parent,
                    }

                assert c.post(ep, json=item(root, "127.0.0.1")).status_code == 422
                assert c.post(ep, json=item(root, "192.0.2.1")).status_code == 422
                assert (
                    c.post(ep, json=item(root) | {"authorized": False}).status_code
                    == 422
                )
                assert c.post(ep, json=item(root)).status_code == 200
                assert c.post(ep, json=item(leaf)).status_code == 409
                assert c.post(ep, json=item(leaf, "10.20.0.2", root)).status_code == 200
                assert (
                    c.post(ep + "?revision=1", json=item(root, parent=leaf)).status_code
                    == 422
                )
                assert c.delete(ep + "/" + root + "?revision=1").status_code == 409
                rows = m.read_devices()
                assert len(rows) == 2

                def tick(outcome):
                    m.apply_results(
                        [(d, outcome, 1 if outcome == "UP" else None) for d in rows]
                    )

                tick("UP")
                tick("TIMEOUT")
                tick("TIMEOUT")
                assert all(d["state"] == "Up" for d in m.read_devices())
                tick("TIMEOUT")
                tick("TIMEOUT")
                assert all(d["state"] == "Down" for d in m.read_devices())
                active = {d["name"]: d["changed"] for d in m.read_devices()}
                group = m.analyze(active, max(active.values()), m.tree(rows))["groups"][
                    0
                ]
                assert group["root"] == root and group["affected"] == [leaf]
                tick("UP")
                events = db.execute(
                    "SELECT state FROM transitions ORDER BY seq"
                ).fetchall()
                assert (
                    events
                    == [("Unknown",)] * 2
                    + [("Up",)] * 2
                    + [("Down",)] * 2
                    + [("Up",)] * 2
                )
                assert c.delete(ep + "/" + leaf + "?revision=1").status_code == 200
                assert c.delete(ep + "/" + root + "?revision=1").status_code == 200
                raise Rollback
        except Rollback:
            print(
                "PASS authorization, validation, duplicate IP, dependency cycle, three misses, deduplication, cause, recovery, retirement"
            )


if __name__ == "__main__":
    run()
