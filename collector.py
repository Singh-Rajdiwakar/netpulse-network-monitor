"""Read only sysUpTime. Explicit inventory, no discovery."""

import asyncio, os, json, ssl, uuid, ipaddress, logging, sys
from datetime import datetime, timezone
from pathlib import Path
import httpx
from pysnmp.hlapi.v3arch.asyncio import (
    SnmpEngine,
    UsmUserData,
    usmHMAC192SHA256AuthProtocol,
    usmAesCfb128Protocol,
    UdpTransportTarget,
    ContextData,
    ObjectType,
    ObjectIdentity,
    get_cmd,
)


async def poll(engine, item):
    prefix = item["credential"]
    user = UsmUserData(
        item["user"],
        os.environ[prefix + "_AUTH"],
        os.environ[prefix + "_PRIV"],
        authProtocol=usmHMAC192SHA256AuthProtocol,
        privProtocol=usmAesCfb128Protocol,
    )
    target = await UdpTransportTarget.create(
        (str(ipaddress.IPv4Address(item["ip"])), item.get("port", 161)),
        timeout=2,
        retries=1,
    )
    err, status, _, values = await get_cmd(
        engine,
        user,
        target,
        ContextData(),
        ObjectType(ObjectIdentity("1.3.6.1.2.1.1.3.0")),
    )
    if err and "timeout" in str(err).lower():
        return "TIMEOUT"
    if err or status or not values:
        raise RuntimeError("SNMP response or credentials invalid")
    int(values[0][1])
    return "UP"


async def main():
    items = json.loads(Path("targets.json").read_text())
    inventory = json.loads(Path("topology.json").read_text())["nodes"]
    devices = {r["device"] for r in items}
    if (
        not items
        or len(devices) != len(items)
        or not devices <= inventory.keys()
        or len(items) > 500
    ):
        raise ValueError("Require 1-500 distinct inventory devices")
    base = os.getenv("PULSE_URL", "https://localhost:8543")
    if not base.startswith("https://"):
        raise ValueError("HTTPS required")
    engine = SnmpEngine()
    missed = dict.fromkeys(devices, 0)
    sem = asyncio.Semaphore(8)

    async def read(item):
        d = item["device"]
        try:
            async with sem:
                result = await poll(engine, item)
        except Exception as error:
            logging.warning("%s poll error %s", d, type(error).__name__)
            missed[d] = 0
            return
        missed[d] = missed[d] + 1 if result == "TIMEOUT" else 0
        if 0 < missed[d] < 3:
            return
        return dict(
            device=d,
            id=str(uuid.uuid4()),
            observed=datetime.now(timezone.utc).isoformat(),
            status="DOWN" if missed[d] else "UP",
        )

    try:
        async with httpx.AsyncClient(
            verify=ssl.create_default_context(cafile=os.getenv("PULSE_CA", "ca.pem")),
            headers={"Authorization": "Bearer " + os.environ["INGEST_KEY"]},
        ) as c:
            while True:
                batch = [
                    r for r in await asyncio.gather(*(read(i) for i in items)) if r
                ]
                if batch:
                    for attempt in range(4):
                        try:
                            response = await c.post(base + "/events", json=batch)
                            response.raise_for_status()
                            print(response.json(), flush=True)
                            break
                        except httpx.HTTPError:
                            if attempt == 3:
                                raise
                            await asyncio.sleep(2**attempt)
                if "--once" in sys.argv:
                    if len(batch) != len(items):
                        raise RuntimeError("Incomplete polling round")
                    break
                await asyncio.sleep(30)
    finally:
        engine.close_dispatcher()


if __name__ == "__main__":
    asyncio.run(main())
