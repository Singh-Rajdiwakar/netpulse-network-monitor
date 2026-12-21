import os
from pysnmp.entity import engine, config
from pysnmp.entity.rfc3413 import cmdrsp, context
from pysnmp.carrier.asyncio.dgram import udp

s = engine.SnmpEngine()
config.add_transport(
    s, udp.DOMAIN_NAME, udp.UdpTransport().open_server_mode(("127.0.0.1", 11611))
)
config.add_v3_user(
    s,
    "lab",
    config.USM_AUTH_HMAC192_SHA256,
    os.environ["LAB_AUTH"],
    config.USM_PRIV_CFB128_AES,
    os.environ["LAB_PRIV"],
)
config.add_vacm_user(s, 3, "lab", "authPriv", (1, 3, 6, 1, 2, 1, 1, 3))
cmdrsp.GetCommandResponder(s, context.SnmpContext(s))
s.transport_dispatcher.job_started(1)
s.transport_dispatcher.run_dispatcher()
