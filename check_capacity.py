"""Regression for the previous 250-device limit. No lifespan, collector or outbound traffic."""

import os
from contextlib import contextmanager
from unittest.mock import patch

import combined as m
from fastapi.testclient import TestClient


def run():
    if os.getenv("TEST_DISPOSABLE") != "yes":
        raise SystemExit(
            "Run only with TEST_DISPOSABLE=yes against an empty disposable database."
        )
    with m.connect() as db:
        assert db.execute("SELECT count(*) FROM monitors").fetchone()[0] == 0

        @contextmanager
        def use_db():
            with db.transaction():
                yield db

        with patch.object(m, "connect", use_db):
            client = TestClient(m.app)
            client.auth = ("operator", os.environ["VIEW_KEY"])
            client.headers["X-Pulse"] = "console"
            count = 1000
            for i in range(count):
                device = {
                    "ip": f"10.91.{i // 250}.{1 + i % 250}",
                    "name": f"Lab-{i:04d}",
                    "parent": "Lab-0000" if i else "",
                    "kind": "Laptop" if i else "Router",
                    "site": "Test",
                    "method": "Ping",
                    "authorized": True,
                }
                res = client.post("/console/inventory", json=device)
                assert res.status_code == 200, (i, res.text)
            names = []
            cursor, end = "", None
            while True:
                rows, end = m.monitor_batch(cursor, end)
                if not rows:
                    break
                assert len(rows) <= 48
                names.extend(d["name"] for d in rows)
                m.apply_results([(d, "UP", 2) for d in rows])
                cursor = rows[-1]["name"]
            assert len(names) == len(set(names)) == count
            assert all(d["state"] == "Up" for d in m.read_devices())
            print(
                f"PASS {count} authenticated adds, batch traversal, simulated replies and readback"
            )
        db.rollback()


if __name__ == "__main__":
    run()
