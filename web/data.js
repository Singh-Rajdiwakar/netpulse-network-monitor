const $ = (id) => document.getElementById(id),
  ic = (name) =>
    '<svg class="ic" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const fmt = (t) =>
  new Date(t * 1000).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
const date = (t) =>
  new Date(t * 1000).toLocaleDateString([], { day: "numeric", month: "short" });
const duration = (s) =>
  s >= 3600
    ? (s / 3600).toFixed(1) + "h"
    : s >= 60
      ? Math.floor(s / 60) + "m"
      : Math.round(s) + "s";
function message(text) {
  $("toast").textContent = text;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("toast").hidden = true), 4000);
}
function demo() {
  const t = tick,
    frames = fixture.frames[scenario],
    frame = frames[Math.min(t, frames.length - 1)],
    now = demoTime - 35 + t;
  const devices = Object.keys(fixture.nodes).map((name, i) => {
    const parent = fixture.edges.find((e) => e[1] === name)?.[0] || "",
      type = name.split("-")[0];
    const state = frame.down.includes(name) ? "Down" : "Up";
    return {
      name,
      site: "Training lab",
      ip: "192.0.2." + (i + 1),
      kind: { Core: "Gateway", Router: "Router", SW: "Switch", Host: "Laptop" }[
        type
      ],
      parent,
      method: "Simulated",
      state,
      checked: now,
      latency: state === "Up" ? ((i * 7) % 18) + 1 : null,
      changed:
        state === "Down"
          ? demoTime - 35 + frames.findIndex((f) => f.down.includes(name))
          : now - 87000,
    };
  });
  const outages = devices
    .filter((d) => d.state === "Down")
    .map((d) => ({
      device: d.name,
      site: d.site,
      start: d.changed,
      end: null,
      seconds: now - d.changed,
      recovered: false,
    }));
  fixture.history.minutes.forEach((m, i) => {
    const days = 13 - i,
      age = days < 5 ? [21, 16, 10, 5, 2][4 - days] * 3600 : (days - 4) * 86400;
    const start = demoTime - age,
      end = start + m * 60;
    if (end >= now - hours * 3600)
      outages.push({
        device: fixture.history.origin[i],
        site: "Training lab",
        start,
        end,
        seconds: end - Math.max(start, now - hours * 3600),
        recovered: true,
      });
  });
  outages.sort((a, b) => b.start - a.start);
  const events = outages
    .flatMap((o) => [
      { device: o.device, state: "Down", stamp: o.start, reason: "No reply" },
      ...(o.end
        ? [{ device: o.device, state: "Up", stamp: o.end, reason: "Recovered" }]
        : []),
    ])
    .filter((e) => e.stamp >= now - hours * 3600)
    .sort((a, b) => b.stamp - a.stamp);
  return {
    at: now,
    hours,
    devices,
    outages,
    events,
    sites: ["Training lab"],
    groups: frame.groups,
    ml: [],
  };
}
const demoTime = Math.floor(Date.now() / 1000);
function processAlerts(s) {
  const fresh = s.events.filter(
    (e) =>
      !notified.has(e.seq) &&
      ["Down", "Up"].includes(e.state) &&
      e.reason !== "Reachable",
  );
  notified = new Set(s.events.map((e) => e.seq));
  if (!first && fresh.length) {
    const e = fresh[0],
      text =
        e.device +
        (e.state === "Up" ? " recovered" : " is down") +
        (fresh.length > 1 ? " · " + (fresh.length - 1) + " other changes" : "");
    $("bell").classList.add("unread");
    message(text);
    if (
      window.Notification &&
      Notification.permission === "granted" &&
      localStorage.pulseAlerts === "yes"
    )
      try {
        new Notification("NetPulse · " + e.site, { body: text });
      } catch {}
  }
  first = false;
}
function buckets() {
  const bins = Array.from({ length: 12 }, () => [0, 0, 0, 0]),
    step = hours * 300,
    first = state.at - hours * 3600;
  for (const o of state.outages) {
    const ix = (t) => Math.min(11, Math.floor((t - first) / step));
    if (o.start >= first) bins[ix(o.start)][0]++;
    if (o.recovered && o.end >= first) bins[ix(o.end)][1]++;
    bins.forEach((b, i) => {
      const begin = first + i * step,
        end = begin + step;
      const overlap =
        Math.min(end, o.end || state.at) - Math.max(begin, o.start);
      if (overlap > 0) {
        b[2]++;
        b[3] += overlap;
      }
    });
  }
  return bins;
}
const pages = {
  overview: "Network overview",
  devices: "Device inventory",
  topology: "Network topology",
  incidents: "Incident history",
  reports: "Network reports",
};
const kinds = [
  "Router",
  "Switch",
  "Laptop",
  "Server",
  "Gateway",
  "Access point",
];
const scenarios = ["Router-07", "Router-12", "Router-03", "SW-02"];
const ranges = {
  1: "Last hour",
  24: "Last 24 hours",
  168: "Last 7 days",
  720: "Last 30 days",
};
let page = location.hash.slice(1),
  mode = offline ? "demo" : "live",
  state,
  scope = "",
  hours = 24,
  tick = 35,
  scenario = 0,
  playing = null,
  request = 0,
  first = true,
  notified = new Set(),
  toastTimer;
if (!Object.hasOwn(pages, page)) page = "overview";
let selected = null,
  filter = "",
  tab = "",
  type = "",
  method = "",
  parent = "",
  pn = 1,
  ipn = 1,
  ifilter = "",
  itab = "",
  hostGroups = true,
  focusNode = "",
  zoom = 1,
  graphKey = "",
  sortKey = "",
  descending = false;
let additions = [],
  view,
  children,
  spans,
  loading = false;
try {
  if (offline) {
    const stored = JSON.parse(localStorage.netpulseLab || "[]");
    const reserved = new Set(Object.keys(fixture.nodes));
    for (const x of stored) {
      if (
        !/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/.test(x.name) ||
        reserved.has(x.name) ||
        !validPrivate(x.ip) ||
        !kinds.includes(x.kind)
      )
        continue;
      additions.push({ ...x, parent: reserved.has(x.parent) ? x.parent : "" });
      reserved.add(x.name);
    }
  }
} catch {}
const hardwareName = (d) =>
  d.name === "Core"
    ? "core"
    : {
        Gateway: "core",
        Router: "router",
        Switch: "switch",
        Server: "stack",
        Laptop: d.name.startsWith("Host-") ? "desktop" : "laptop",
        "Access point": "wifi",
      }[d.kind] || "desktop";
function art(icon, status = "Up", size = 60) {
  return `<svg aria-hidden="true" class="hardware t-${status}" style="width:${size}px" viewBox="0 0 160 100"><use href="#hw-${icon}" width="160" height="100"/></svg>`;
}
function label(s) {
  return s === "Up" ? "Online" : s;
}
function badge(s) {
  return `<span class="badge t-${s}">${label(s)}</span>`;
}
function status(s) {
  return `<span class="state t-${s}">${ic(s === "Down" ? "circle-x" : s === "Up" ? "circle-check" : "circle-help")}${label(s)}</span>`;
}
function dot(s) {
  return `<span class="dot t-${s}"></span>`;
}
function btn(icon, title, attr = "", text = "") {
  return `<button title="${esc(title)}" aria-label="${esc(title)}" ${attr}>${ic(icon)}${esc(text)}</button>`;
}
function options(list, sel) {
  return list
    .map((x) => {
      let [v, n] = Array.isArray(x) ? x : [x, x];
      return `<option value="${esc(v)}" ${String(v) === String(sel) ? "selected" : ""}>${esc(n)}</option>`;
    })
    .join("");
}
function choose(id, label, list, sel) {
  return `<label class="choose"><select id="${id}" aria-label="${label}">${options(list, sel)}</select>${ic("chevron-down")}</label>`;
}
function empty(t, body = "", action = "") {
  return `<div class="empty">${ic("network")}<h3>${esc(t)}</h3><p>${esc(body)}</p>${action}</div>`;
}
function ago(t) {
  if (t == null) return "Pending";
  const n = Math.max(0, Math.floor(state.at - t));
  return `<time title="${date(t)} · ${fmt(t)}">${n < 60 ? n + "s" : n < 3600 ? Math.floor(n / 60) + "m" : n < 86400 ? Math.floor(n / 3600) + "h" : Math.floor(n / 86400) + "d"} ago</time>`;
}
function timeLabel(t) {
  return date(t) + " · " + fmt(t);
}
function splitTime(t) {
  return (
    ("0" + Math.floor(t / 60)).slice(-2) + ":" + ("0" + (t % 60)).slice(-2)
  );
}
const addButton = () =>
  btn("plus", "Add device", 'class="primary" data-add', "Add device");
function hydrate(data) {
  state = data;
  if (mode === "demo") {
    state.devices.push(
      ...additions.map((x) => ({
        ...x,
        method: "Simulated",
        state: "Unknown",
        manual: true,
      })),
    );
    state.parents = state.devices.map((d) => d.name);
  }
  view = new Map(state.devices.map((d) => [d.name, d]));
  children = new Map();
  spans = new Map();
  for (const d of state.devices) {
    const p = view.has(d.parent) ? d.parent : "";
    if (!children.has(p)) children.set(p, []);
    children.get(p).push(d);
  }
  for (const [name, s, start, end] of state.spans || []) {
    if (!spans.has(name)) spans.set(name, []);
    spans.get(name).push({ s, start, end });
  }
}
function counts() {
  let up = 0,
    down = 0;
  for (let d of state.devices) {
    if (d.state === "Up") up++;
    if (d.state === "Down") down++;
  }
  const total = view.size,
    known = up + down;
  return {
    up,
    down,
    known,
    total,
    unknown: total - known,
    pct: known ? Math.round((100 * up) / known) : null,
  };
}
function descendants(name) {
  const list = [...(children.get(name) || [])];
  for (let i = 0; i < list.length; i++)
    list.push(...(children.get(list[i].name) || []));
  return list;
}
function resetFilters() {
  selected = null;
  filter = tab = type = method = parent = ifilter = itab = focusNode = "";
  pn = ipn = 1;
  graphKey = "";
}
async function load() {
  const id = ++request;
  loading = true;
  try {
    let data;
    if (mode === "demo") data = demo();
    else {
      const res = await fetch(
        "/console/data?" + new URLSearchParams({ hours, site: scope }),
        { signal: AbortSignal.timeout(12000) },
      );
      if (!res.ok) throw Error("Read failed");
      data = await res.json();
    }
    if (id !== request) return;
    if (mode === "live") processAlerts(data);
    hydrate(data);
    $("err").hidden = true;
    render();
  } catch (e) {
    if (id !== request) return;
    console.error(e);
    $("err").hidden = false;
    $("err").innerHTML =
      'Cannot refresh. Readings may be stale. <button class="link" data-retry>Retry</button>';
  } finally {
    if (id === request) loading = false;
  }
}
function stop() {
  clearInterval(playing);
  playing = null;
}
function switchMode(m) {
  stop();
  mode = m;
  scope = "";
  resetFilters();
  first = true;
  notified.clear();
  $("bell").classList.remove("unread");
  state = null;
  $("workspace").innerHTML =
    '<div class="skeleton"></div><div class="skeleton large"></div>';
  return load();
}
function replay(compact = false) {
  if (mode !== "demo") return "";
  return `<div class="replay ${compact ? "compact" : ""}">${compact ? "" : `<div class="align"><strong class="align">${ic("triangle-alert").replace('class="ic"', 'class="ic alert"')}Simulated outage</strong>${choose("scenario", "Failure scenario", scenarios, scenarios[scenario])}</div>`}<button class="play" id="play">${ic(playing ? "pause" : "play")}${playing ? "Pause" : "Replay"}</button><input id="time" type="range" min="0" max="60" value="${tick}" aria-label="Replay position in seconds" style="--pct:${(tick / 60) * 100}%"><output id="timer">${splitTime(tick)} / 01:00</output></div>`;
}
function heading() {
  const time =
    page === "overview" || page === "reports" || page === "incidents";
  return `<div class="heading"><div class="align"><h1>${pages[page]}</h1>
 ${btn(mode === "demo" ? "flask-conical" : "radio", "Choose data source", 'id="mode" class="mode"', mode === "demo" ? "Simulator" : "Live network")}</div>
 <div class="tools">${mode === "demo" ? `<button id="lab" title="Training lab settings">Training lab ${ic("chevron-down")}</button>` : choose("site", "Location", [["", "All locations"], ...state.sites], scope)}
 ${time ? choose("hours", "Time range", Object.entries(ranges), hours) : btn("download", "Export data", 'data-export="json"', "Export")}
 ${addButton()}</div></div>`;
}
