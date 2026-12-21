"""Rebuild the two frontend entry points from local assets. No third-party tools needed."""

import base64
import re
from pathlib import Path

base = Path(__file__).resolve().parent
web = base / "web"


def read(name):
    return (web / name).read_text(encoding="utf8")


def sprite(name):
    return read("assets/" + name + ".svg").replace(
        "<svg ",
        '<svg aria-hidden="true" width="0" height="0" style="position:absolute" ',
    )


css = "\n".join(read(n + ".css") for n in ["base", "board", "other", "responsive"])
for font in ["inter", "montserrat"]:
    raw = (web / "assets" / (font + ".woff2")).read_bytes()
    css = css.replace(
        "@" + font + "@", "data:font/woff2;base64," + base64.b64encode(raw).decode()
    )
html = re.sub(
    r"{{([a-z-]+)}}",
    r'<svg class="ic" aria-hidden="true"><use href="#i-\1"/></svg>',
    read("shell.html"),
)
js = "\n".join(
    read(n + ".js") for n in ["data", "network", "views", "dialogs", "actions"]
)
html = (
    html.replace("<!--SPRITE-->", sprite("hardware") + sprite("lucide"))
    .replace("/*CSS*/", css)
    .replace("/*FIXTURE*/", read("fixture.json"))
    .replace("/*JS*/", js)
)
for out, flag in [("console.html", "false"), ("Preview.html", "true")]:
    (base / out).write_text(html.replace("/*OFFLINE*/", flag), encoding="utf8")
