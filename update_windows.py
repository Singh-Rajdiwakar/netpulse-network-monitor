"""In-place upgrade of an existing Combined installation. Standard library only."""

import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
FILES = [
    "combined.py",
    "console.html",
    "Preview.html",
    "live.html",
    "index.html",
    "inter-LICENSE.txt",
    "montserrat-LICENSE.txt",
    "Lucide-LICENSE.txt",
    "Design.md",
    "README.md",
    "INSTALL.txt",
    "build_ui.py",
    "check_capacity.py",
    "web/shell.html",
    "web/data.js",
    "web/network.js",
    "web/views.js",
    "web/dialogs.js",
    "web/actions.js",
    "web/base.css",
    "web/board.css",
    "web/other.css",
    "web/responsive.css",
    "web/fixture.json",
    "web/assets/inter.woff2",
    "web/assets/montserrat.woff2",
    "web/assets/hardware.svg",
    "web/assets/lucide.svg",
]


def validate(target):
    target = target.resolve()
    if target == HERE or not all(
        (target / n).is_file()
        for n in (
            "combined.py",
            "console.html",
            "start.py",
            "monitor.sql",
            "compose.yaml",
            ".env",
            "snmp.env",
        )
    ):
        raise ValueError(
            "Select the OLD NetPulseCombined folder containing .env and combined.py."
        )
    if "name: netpulsecombined" not in (target / "compose.yaml").read_text(
        encoding="utf8"
    ):
        raise ValueError("This is not a standard NetPulseCombined installation.")
    for name in FILES:
        dest = target / name
        if dest.resolve() != dest or (dest.exists() and not dest.is_file()):
            raise ValueError("Unsupported path in installation: " + name)
        if not (HERE / name).is_file():
            raise ValueError("Extract the full new ZIP first. Missing " + name)
    return target


def update(target):
    target = validate(target)
    backup = Path(tempfile.mkdtemp(prefix="NetPulse-backup-", dir=target.parent))
    changed = []
    for name in FILES:
        if (target / name).exists():
            (backup / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(target / name, backup / name)
    print("Backup:", backup)
    try:
        for name in FILES:
            dest = target / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(dir=dest.parent, delete=False) as tmp:
                tmp.write((HERE / name).read_bytes())
            os.replace(tmp.name, dest)
            changed.append(name)
    except OSError:
        for name in reversed(changed):
            if (backup / name).is_file():
                shutil.copy2(backup / name, target / name)
            else:
                (target / name).unlink(missing_ok=True)
        raise
    return backup


def main():
    default = Path.home() / "Downloads" / "NetPulse-Sow" / "NetPulseCombined"
    print("Use this updater only for a previous NetPulseCombined installation.")
    print("Existing folder:", default)
    raw = (
        input("Press Enter for that folder, or paste your OLD installation folder: ")
        .strip()
        .strip('"')
    )
    target = validate(Path(raw) if raw else default)
    print("Update files in", target)
    print(
        "A backup will be saved beside the old folder. Credentials and data volumes stay in place."
    )
    if input("Update and restart the app? [y/N] ").strip().lower() != "y":
        return
    update(target)
    print("Update installed. Keep using this folder:", target)
    sys.exit(subprocess.call([sys.executable, "start.py"], cwd=target))


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError) as error:
        sys.exit(str(error))
