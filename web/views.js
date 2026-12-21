function spark(values, color = "var(--mint)", step = false) {
  const max = Math.max(1, ...values),
    y = (x) => 36 - (x / max) * 32;
  const path = values
    .map((v, i) =>
      i ? (step ? `H${i * 16}V${y(v)}` : `L${i * 16} ${y(v)}`) : "M0 " + y(v),
    )
    .join("");
  const end = (values.length - 1) * 16;
  return `<svg class="spark" viewBox="0 0 ${end + 4} 40" preserveAspectRatio="none" aria-hidden="true" style="color:${color}"><path d="${path}V40H0Z" fill="currentColor" opacity=".07"/><path d="${path}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>${step ? "" : `<circle cx="${end}" cy="${y(values.at(-1))}" r="3.1" fill="currentColor"/>`}</svg>`;
}
function running(xs) {
  let n = 0;
  return xs.map((x) => (n += x));
}
function stats() {
  const bins = buckets(),
    o = state.outages;
  const items = [
    [
      "triangle-alert",
      "New outages",
      "red",
      bins.reduce((n, b) => n + b[0], 0),
    ],
    ["circle-check", "Recovered", "mint", o.filter((x) => x.recovered).length],
    ["layers", "Peak volume", "slate", Math.max(...bins.map((b) => b[2]))],
    [
      "clock",
      "Downtime",
      "amber",
      duration(o.reduce((a, x) => a + x.seconds, 0)),
    ],
  ];
  return `<section class="stats">${items.map(([icon, name, tone, v], i) => `<div style="--tone:var(--${tone})"><div class="align">${ic(icon)}${name}</div><div class="row"><b>${v}</b>${spark(i === 2 ? bins.map((b) => b[i]) : running(bins.map((b) => b[i])), "var(--tone)")}</div></div>`).join("")}</section>`;
}
function health() {
  const { up, down, total, unknown, pct } = counts(),
    sum = state.outages.reduce((n, x) => n + x.seconds, 0);
  return `<section class="health"><div><span>Network health</span><div class="align"><b>${pct == null ? "—" : pct + "%"}</b><div class="track" title="Online share of reporting devices"><i style="width:${pct || 0}%"></i><u style="width:${pct === null ? 0 : 100 - pct}%"></u></div><small>${pct === null ? "Awaiting data" : pct + "% / " + (100 - pct) + "%"}</small></div></div>
 <div><span>Total devices</span><b>${total}</b></div>
 <div><span class="align">${dot("Up")}Online</span><b>${up}</b></div>
 <div><span class="align">${dot("Down")}Offline</span><div class="align"><b>${down}</b>${unknown ? `<small>${unknown} unknown</small>` : ""}</div></div>
 <div><span>Downtime</span><div class="align"><b>${duration(sum)}</b>${spark(running(buckets().map((x) => x[3])), "var(--mint)", true)}</div></div></section>`;
}
function activity(limit = 3) {
  if (!state.events.length)
    return empty(
      "No recent activity",
      "New changes appear here automatically.",
    );
  // The overview summarizes a correlated incident once. The bell retains the full event stream.
  const group = limit === 3 && state.groups[0];
  const related = new Set(group?.affected || []);
  const source = group
    ? state.events.filter(
        (e) =>
          !related.has(e.device) ||
          e.stamp < (view.get(group.root)?.changed || 0),
      )
    : state.events;
  return `<div class="events">${source
    .slice(0, limit)
    .map(
      (e) =>
        `<div><span class="t-${e.state}">${ic(e.state === "Down" ? "triangle-alert" : e.state === "Up" ? "circle-check" : "info")}</span><div><span>${esc(e.device)} ${e.state === "Down" ? "went down" : e.state === "Up" ? (e.reason === "Recovered" ? "recovered" : "came online") : esc(e.reason)}</span><small>${e.state === "Down" ? (group && group.root === e.device && e.stamp === view.get(group.root)?.changed ? group.affected.length + " downstream devices affected" : "No response from device") : e.state === "Up" ? "Device reachable" : esc(e.state)}</small></div><time title="${timeLabel(e.stamp)}">${fmt(e.stamp)}</time></div>`,
    )
    .join("")}</div>`;
}
function cause(g = state.groups[0]) {
  return `<div class="cause"><h2 class="align"><span class="${g ? "alert" : "positive"}">${ic(g ? "triangle-alert" : "circle-check")}</span>Root cause</h2>
 ${
   g
     ? `<div class="align origin"><h3>${esc(g.root)}</h3>${badge("Down")}</div>
 <p>${g.affected.length} downstream devices affected</p>
 <div class="row score" title="Graph evidence based on the share of downstream failures and alert timing"><span>Confidence</span><strong>${g.score}%</strong></div>
 <div class="track"><i style="width:${g.score}%"></i></div>
 <button class="link" data-inspect="${esc(g.root)}">Inspect device ${ic("arrow-up-right")}</button>`
     : `<p class="spaced">${view.size ? "No active outage to investigate." : "Add your first device to start monitoring."}</p>`
 }</div>`;
}
function lineChart() {
  const bins = buckets(),
    max = Math.max(4, ...bins.flatMap((b) => b.slice(0, 2))),
    top = Math.ceil(max / 4) * 4;
  const point = (b, i) => [i * 55, 131 - (b / top) * 128];
  const lines = [0, 1]
    .map((j) => {
      const points = bins.map((b, i) => point(b[j], i));
      const d =
        points
          .map(([x, y], i) => (i ? "H" + x + "V" + y : "M0 " + y))
          .join("") + "H660";
      return `<path d="${d}" fill="none" stroke="var(--${j ? "mint" : "red"})" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`;
    })
    .join("");
  const xLabel = (i) => {
    const t = state.at - (12 - i) * hours * 300;
    return hours <= 24 ? fmt(t).slice(0, 5) : date(t);
  };
  return `<section class="chart"><div class="row"><h2>Incident volume</h2><div class="keys"><span>New</span><span>Recovered</span></div></div>
 <div class="plot">${[0, 1, 2, 3, 4].map((i) => `<span style="top:${(100 * i) / 4}%">${top - (i * top) / 4}</span>`).join("")}
 <svg viewBox="0 0 660 134" preserveAspectRatio="none">${lines}</svg><div class="hit">${bins.map(([n, r], i) => `<button class="zone" aria-label="${xLabel(i)} · ${n} new · ${r} recovered"></button>`).join("")}</div><output hidden></output>
 <div class="ticks">${bins.map((b, i) => `<small>${xLabel(i)}</small>`).join("")}</div></div></section>`;
}
function smallList() {
  const ds = state.devices.filter((d) => d.kind === "Router");
  const list = (
    ds.length >= 3
      ? ds
      : [...ds, ...state.devices.filter((d) => d.kind !== "Router")]
  ).slice(0, 3);
  return `<section class="preview-list"><div class="row"><h2>Devices</h2><a class="link align" href="#devices">View all ${ic("arrow-up-right")}</a></div>
 ${list.length ? `<div class="scroll"><table><thead><tr><th>Device</th><th>IP address</th><th>Status</th><th>Latency</th></tr></thead><tbody>${list.map((d) => `<tr data-inspect="${d.name}"><td><button class="link">${art(hardwareName(d), d.state, 30)}${d.name}</button></td><td>${d.ip}</td><td class="t-${d.state}"><div class="align">${dot(d.state)}${label(d.state)}</div></td><td>${lat(d)}</td></tr>`).join("")}</tbody></table></div>` : empty("No devices in this view")}</section>`;
}
const lat = (d) => (d.latency == null ? "—" : d.latency + " ms");
function overview() {
  return (
    health() +
    `<div class="main-grid">${topology(false)}<section class="summary">${cause()}<hr><h2>Recent activity</h2>${activity()}</section></div><div class="half">${smallList()}${lineChart()}</div>`
  );
}
function pager(total, pageNo, kind) {
  const max = Math.ceil(total / 10),
    from = Math.max(1, Math.min(max - 4, pageNo - 2)),
    p = [];
  const make = (i, str) =>
    `<button data-num="${i}" data-list="${kind}" ${i < 1 || i > max ? "disabled" : ""} ${i === pageNo ? 'aria-current="page"' : ""} aria-label="Page ${i}">${str}</button>`;
  for (let i = from; i <= Math.min(from + 4, max); i++) p.push(make(i, i));
  if (from > 1) p.unshift(make(1, 1), "…");
  if (from + 4 < max) p.push("…", make(max, max));
  return total
    ? `<div class="row pager"><span>${(pageNo - 1) * 10 + 1}–${Math.min(total, pageNo * 10)} of ${total}</span><div class="controls">${make(pageNo - 1, ic("chevron-left"))}${p.join("")}${make(pageNo + 1, ic("chevron-right"))}</div></div>`
    : "";
}
function availability(d) {
  const bins = 42,
    step = (hours * 3600) / bins;
  const spansForDevice = spans.get(d.name) || [];
  const failures =
    mode === "demo" ? state.outages.filter((o) => o.device === d.name) : [];
  let parts = "";
  for (let i = 0; i < bins; i++) {
    const end = state.at - (bins - 1 - i) * step,
      start = end - step;
    let s = "Unknown";
    if (mode === "demo" && !d.manual)
      s = failures.some((o) => o.start <= end && (o.end || state.at) > start)
        ? "Down"
        : "Up";
    if (mode === "live") {
      for (const a of spansForDevice) {
        if (a.start <= end && a.end > start) {
          if (a.s === "Down") {
            s = "Down";
            break;
          }
          if (a.s === "Up") s = "Up";
        }
      }
    }
    if (i === bins - 1 && d.state === "Unknown") s = "Unknown";
    parts += `<i class="t-${s}" title="${timeLabel(start)} · ${label(s)}"></i>`;
  }
  return `<h3>Availability</h3><div class="segments" aria-label="Recorded states in the selected time range">${parts}</div><div class="row"><small>${hours > 24 ? hours / 24 + " days ago" : hours + "h ago"}</small><small>Now</small></div>`;
}
function details(d, dialog = false) {
  const chain = descendants(d.name),
    affected = chain.filter((n) => n.state === "Down");
  const sw = affected.filter((n) => n.kind === "Switch").length,
    hosts = affected.filter((n) =>
      ["Laptop", "Server"].includes(n.kind),
    ).length;

  const impacted = affected.length;
  const editable = mode === "live" || d.manual;
  return `<div class="row"><h2 id="${dialog ? "modalTitle" : "detailTitle"}">Device details</h2>${btn("x", "Close", dialog ? 'class="bare" data-close' : 'class="bare" data-deselect')}</div>
 <div class="product">${art(hardwareName(d), d.state, 218)}</div>
 <div class="align detail-name"><h3>${d.name}</h3>${badge(d.state)}</div><code>${d.ip}</code>
 <div class="props">${[
   ["Location", esc(d.site)],
   ["Method", d.method],
   ["Upstream", esc(d.upstream || d.parent || "Independent")],
   ["Last check", ago(d.checked)],
 ]
   .map(([n, v]) => `<div class="row"><span>${n}</span><span>${v}</span></div>`)
   .join("")}</div>
 ${d.fault ? `<p class="fault">${esc(d.fault)}</p>` : ""}
 <div class="avail">${availability(d)}</div>
 <div class="impact"><div class="align"><span class="${impacted ? "alert" : "positive"}">${ic(impacted ? "triangle-alert" : "network")}</span><h3>Downstream impact</h3></div>
 <p>${impacted} devices affected</p><small>${sw} switches &nbsp; · &nbsp; ${hosts} hosts</small></div>
 <div class="detail-actions"><button data-focus="${d.name}">View topology ${ic("arrow-up-right")}</button>${editable ? btn("pencil", "Edit device", `class="ico" data-edit="${d.name}"`) + btn("trash-2", "Retire device", `class="ico alert" data-retire="${d.name}"`) : ""}</div>`;
}
function searchbar(id, text, value) {
  return `<label class="field">${ic("search")}<input type="search" autocomplete="off" id="${id}" aria-label="${text}" placeholder="${text}" value="${esc(value)}"></label>`;
}
function match(d, q) {
  return [d.name, d.ip, d.site]
    .join(" ")
    .toLowerCase()
    .includes(q.trim().toLowerCase());
}
function devicePage() {
  const base = state.devices.filter(
    (d) =>
      match(d, filter) &&
      (!type || d.kind === type) &&
      (!method || d.method === method) &&
      (!parent || d.parent === parent),
  );
  const list = base.filter((d) => !tab || d.state === tab);
  const ordering = new Map(
    [...(state.groups || [])].map((g, i) => [g.root, i]),
  );
  const level = (d) =>
    ordering.has(d.name)
      ? -1
      : d.state === "Down"
        ? 0
        : d.state === "Unknown"
          ? 1
          : 2;
  if (!sortKey)
    list.sort(
      (a, b) =>
        level(a) - level(b) ||
        (ordering.get(a.name) || 0) - (ordering.get(b.name) || 0),
    );
  if (sortKey)
    list.sort(
      (a, b) =>
        String(a[sortKey] ?? "").localeCompare(
          String(b[sortKey] ?? ""),
          undefined,
          { numeric: true },
        ) * (descending ? -1 : 1),
    );
  pn = Math.max(1, Math.min(pn, Math.ceil(list.length / 10)));
  const rows = list.slice((pn - 1) * 10, pn * 10);
  if (selected === null || (selected && !list.some((d) => d.name === selected)))
    selected = rows[0]?.name || null;
  if (
    selected &&
    list.length &&
    !rows.some((d) => d.name === selected) &&
    !filter &&
    !tab &&
    !type &&
    !method &&
    !parent
  ) {
    const which = list.findIndex((d) => d.name === selected);
    if (which >= 0) {
      pn = Math.floor(which / 10) + 1;
      rows.splice(0, rows.length, ...list.slice((pn - 1) * 10, pn * 10));
    }
  }
  const detail = view.get(selected);
  const tabs = [
    ["", "All devices"],
    ["Up", "Online"],
    ["Down", "Down"],
    ["Unknown", "Unknown"],
  ]
    .map(([k, n]) => {
      const count = k ? base.filter((d) => d.state === k).length : base.length;
      return k === "Unknown" && !count && tab !== k
        ? ""
        : `<button data-tab="${k}" aria-pressed="${k === tab}">${k ? dot(k) : ""}${n}<span>${count}</span></button>`;
    })
    .join("");
  return `<div class="inventory ${detail ? "with-detail" : ""}"><section class="list"><div class="tabs">${tabs}</div>
 <div class="filters">${searchbar("filter", "Search by name or IP address", filter)}${choose("type", "Device type", [["", "Type"], ...kinds], type)}${btn("settings-2", "Additional filters", 'id="filters"', method || parent ? "Filters •" : "Filters")}</div>
 ${
   rows.length
     ? `<div class="scroll"><table><thead><tr>${[
         ["name", "Device"],
         ["ip", "IP address"],
         ["state", "Status"],
         ["latency", "Latency"],
         ["parent", "Upstream"],
         ["checked", "Last check"],
       ]
         .map(
           ([k, n]) =>
             `<th><button class="link" data-sort="${k}">${n} ${k === sortKey ? (descending ? "↓" : "↑") : ""}</button></th>`,
         )
         .join("")}</tr></thead>
 <tbody>${rows.map((d) => `<tr data-select="${d.name}" aria-selected="${d === detail}"><td><button class="link">${art(d.kind === "Switch" ? "stack" : hardwareName(d), d.state, 57)}<b>${d.name}</b></button></td><td>${d.ip}</td><td>${status(d.state)}</td><td>${lat(d)}</td><td>${esc(d.upstream || d.parent || "—")}</td><td>${ago(d.checked)}</td></tr>`).join("")}</tbody></table></div>`
     : empty(
         "No matching devices",
         base.length || view.size
           ? "Try another filter or clear the search."
           : "Add a device to start monitoring.",
         view.size ? "<button data-clear>Clear filters</button>" : addButton(),
       )
 }
 ${pager(list.length, pn, "devices")}</section>
 ${detail ? `<section class="detail">${details(detail)}</section>` : ""}</div>`;
}
function incidents() {
  const list = state.outages.filter(
    (o) => (!itab || (itab === "active" ? !o.end : o.end)) && match(o, ifilter),
  );
  ipn = Math.max(1, Math.min(ipn, Math.ceil(list.length / 10)));
  return (
    stats() +
    `<div class="main-grid history"><section><div class="row"><h2>Device outages · ${list.length}</h2>${btn("download", "Download CSV", 'data-export="incidents"', "CSV")}</div>
 <div class="filters spaced">${searchbar("ifilter", "Search device or location", ifilter)}${choose(
   "outcome",
   "Outcome",
   [
     ["", "All outcomes"],
     ["active", "Active"],
     ["closed", "Closed"],
   ],
   itab,
 )}</div>
 ${
   list.length
     ? `<div class="scroll"><table><thead><tr><th>Device</th><th>Location</th><th>Started</th><th>Duration</th><th>Outcome</th></tr></thead><tbody>${list
         .slice((ipn - 1) * 10, ipn * 10)
         .map(
           (o) =>
             `<tr data-case="${state.outages.indexOf(o)}"><td><button class="link">${esc(o.device)}</button></td><td>${esc(o.site)}</td><td>${timeLabel(o.start)}</td><td>${duration(o.seconds)}</td><td>${o.recovered ? '<span class="positive">✓ Recovered</span>' : o.end ? "Closed" : status("Down")}</td></tr>`,
         )
         .join("")}</tbody></table></div>`
     : empty("No outages found", "Try changing the time range or filters.")
 }
 ${pager(list.length, ipn, "incidents")}</section><section class="summary">${cause()}${state.ml?.length ? `<div class="spaced"><h3>Model ranking</h3><p class="small">Trained on simulated faults</p><div class="props">${state.ml.map((m) => `<div class="row"><button class="link" data-inspect="${esc(m.device)}">${esc(m.device)}</button><span>${m.score.toFixed(2)}</span></div>`).join("")}</div></div>` : ""}<hr><h2>Recent activity</h2>${activity(6)}</section></div>`
  );
}
function totals() {
  const map = new Map();
  for (const o of state.outages) {
    const r = map.get(o.device) || { name: o.device, n: 0, seconds: 0 };
    r.n++;
    r.seconds += o.seconds;
    map.set(o.device, r);
  }
  return [...map.values()].sort((a, b) => b.seconds - a.seconds);
}
function reports() {
  const rows = totals(),
    closed = state.outages.filter(
      (o) => o.recovered && o.start >= state.at - hours * 3600,
    );
  const mean = closed.length
    ? duration(closed.reduce((s, o) => s + o.seconds, 0) / closed.length)
    : "—";
  return (
    stats() +
    `<div class="half reports">${lineChart()}<section><h2>Recovery performance</h2><p>Complete outages in the selected period</p>
 <div class="props">${[
   ["Mean recovery time", mean],
   ["Complete recoveries", closed.length],
   ["Active cause groups", state.groups.length],
 ]
   .map(([k, v]) => `<div class="row">${k}<b>${v}</b></div>`)
   .join("")}</div></section></div>
 <section class="spaced"><div class="row reporthead"><h2>Downtime by device</h2><div class="controls">${btn("download", "Download full report", 'data-export="json"', "JSON") + btn("download", "Download downtime", 'data-export="downtime"', "CSV") + btn("file-text", "Print or save as PDF", 'id="print"', "Print")}</div></div>
 ${rows.length ? `<div class="scroll report-table"><table><thead><tr><th>Device</th><th>Outages</th><th>Device time</th><th>Relative duration</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r.name)}</td><td>${r.n}</td><td>${duration(r.seconds)}</td><td><div class="track"><i style="width:${(r.seconds / Math.max(1, rows[0].seconds)) * 100}%"></i></div></td></tr>`).join("")}</tbody></table></div>` : empty("No downtime recorded")}
 <p class="small spaced">Device time adds overlapping outages independently. Confidence is a graph evidence score, based on downstream failures and their timing.</p></section>`
  );
}
