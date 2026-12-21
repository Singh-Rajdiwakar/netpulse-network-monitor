import datetime as dt
import ipaddress
import os
from pathlib import Path

import uvicorn
from cryptography import x509
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives import serialization as ser
from cryptography.hazmat.primitives.asymmetric import ec

os.umask(0o077)
p = Path("/tls")
if not (p / "cert.pem").exists():
    if os.getenv("EXTERNAL_TLS") == "1":
        raise RuntimeError("Missing site certificate")
    k = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "localhost")])
    now = dt.datetime.now(dt.UTC)
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(k.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - dt.timedelta(minutes=5))
        .not_valid_after(now + dt.timedelta(days=90))
        .add_extension(
            x509.SubjectAlternativeName(
                [
                    x509.DNSName("localhost"),
                    x509.DNSName("app"),
                    x509.IPAddress(ipaddress.ip_address("127.0.0.1")),
                ]
            ),
            False,
        )
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), True)
        .sign(k, hashes.SHA256())
    )
    (p / "key.pem").write_bytes(
        k.private_bytes(ser.Encoding.PEM, ser.PrivateFormat.PKCS8, ser.NoEncryption())
    )
    for filename in ("ca.pem", "cert.pem"):
        (p / filename).write_bytes(cert.public_bytes(ser.Encoding.PEM))
uvicorn.run(
    "combined:app",
    host="0.0.0.0",
    port=8000,
    ssl_keyfile="/tls/key.pem",
    ssl_certfile="/tls/cert.pem",
    access_log=False,
)
