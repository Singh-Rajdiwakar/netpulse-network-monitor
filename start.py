import hashlib
import os
import shutil
import ssl
import subprocess
import sys
import urllib.request
import webbrowser
from pathlib import Path

os.chdir(Path(__file__).resolve().parent)
if not shutil.which("docker"):
    os.environ["PATH"] = (
        os.path.join(
            os.environ.get("ProgramFiles", r"C:\Program Files"),
            "Docker",
            "Docker",
            "resources",
            "bin",
        )
        + os.pathsep
        + os.environ.get("PATH", "")
    )
if not shutil.which("docker"):
    sys.exit("Start Docker Desktop and confirm docker.exe is on PATH.")
if not Path(".env").exists():
    volumes = subprocess.run(
        [
            "docker",
            "volume",
            "ls",
            "-q",
            "--filter",
            "label=com.docker.compose.project=netpulsecombined",
        ],
        capture_output=True,
        check=False,
        text=True,
    )
    if volumes.returncode:
        sys.exit("Start Docker Desktop, wait for Engine running, then retry.")
    if volumes.stdout.strip():
        sys.exit(
            "Existing NetPulseCombined data found. Keep the old .env and run Update-Windows.bat from this folder. Do not delete volumes."
        )

    subprocess.run([sys.executable, "setup_keys.py"], check=True)
for name in ("topology.json", "init.sh", "monitor.sql"):
    Path(name).chmod(0o644)
subprocess.run(["docker", "compose", "up", "-d", "--build", "--wait"], check=True)
cert = subprocess.check_output(
    ["docker", "compose", "exec", "-T", "app", "cat", "/tls/ca.pem"]
)
Path("ca.pem").write_bytes(cert)
origin = "https://127.0.0.1:8543"
with urllib.request.urlopen(
    origin + "/ready", context=ssl.create_default_context(cafile="ca.pem"), timeout=8
) as r:
    if r.status != 200:
        sys.exit("Health check failed")
print(
    "Verified the local TLS endpoint. Compare the certificate SHA-256 in your browser."
)
print(hashlib.sha256(ssl.PEM_cert_to_DER_cert(cert.decode())).hexdigest())
print(
    "Open "
    + origin
    + "/console . Sign in as operator with VIEW_KEY in this folder's .env file."
)
if sys.platform == "win32":
    key = next(
        line.split("=", 1)[1]
        for line in Path(".env").read_text().splitlines()
        if line.startswith("VIEW_KEY=")
    )
    if input("Copy login password to clipboard? [y/N] ").lower() == "y":
        subprocess.run(["clip.exe"], input=key, text=True, check=True)
webbrowser.open(origin + "/console")
