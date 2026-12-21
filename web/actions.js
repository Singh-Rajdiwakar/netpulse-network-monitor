function render() {
  if (!state) return;
  const active = document.activeElement,
    inView = $("workspace").contains(active);
  const id = inView ? active.id : "",
    savedStart = active?.selectionStart;
  const scroll = [...document.querySelectorAll(".scroll,.tabs")].map((v) => [
    v.scrollLeft,
    v.scrollTop,
  ]);
  const focused = inView ? active.closest("[data-name]")?.dataset.name : null;
  for (const a of $("nav").querySelectorAll("a")) {
    if (a.hash === "#" + page) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  const body =
    page === "overview"
      ? overview()
      : page === "devices"
        ? devicePage()
        : page === "topology"
          ? topology(true) + stats()
          : page === "incidents"
            ? incidents()
            : reports();
  const bar = page === "overview" ? "" : replay();
  const panel = $("workspace");
  // Keep a range input under the pointer intact while the replay is scrubbed.
  const range = $("time"),
    moving = range && (active === range || dragRange);
  panel.innerHTML = heading() + bar + body;
  if (moving && $("time")) {
    $("time").replaceWith(range);
    range.value = tick;
    range.style.setProperty("--pct", (tick / 60) * 100 + "%");
  }
  panel.setAttribute("aria-busy", "false");
  document.title = pages[page] + " · NetPulse";
  paintGraph();
  document.querySelectorAll(".scroll,.tabs").forEach((v, i) => {
    if (scroll[i]) v.scrollTo(...scroll[i]);
  });
  if (id && $(id)) {
    $(id).focus({ preventScroll: true });
    if (savedStart != null && $(id).type === "search")
      $(id).setSelectionRange(savedStart, savedStart);
  }
  if (focused)
    document
      .querySelector('[data-name="' + CSS.escape(focused) + '"]')
      ?.focus({ preventScroll: true });
}
let dragRange = false,
  startAtBeginning = true;
function go(name) {
  $("modal").close();
  $("nav").classList.remove("open");
  $("menu").setAttribute("aria-expanded", "false");
  if (location.hash !== "#" + name) {
    location.hash = name;
    return;
  }
  page = name;
  window.scrollTo(0, 0);
  render();
}
window.onhashchange = () => {
  const k = location.hash.slice(1);
  go(Object.hasOwn(pages, k) ? k : "overview");
};
function selectDevice(name) {
  selected = name;
  if (matchMedia("(max-width: 900px)").matches) inspect(name);
  render();
}
function download(what) {
  const csv = what !== "json";
  let data = state;
  if (what === "incidents") {
    const rows = state.outages.filter(
      (o) =>
        (!itab || (itab === "active" ? !o.end : o.end)) && match(o, ifilter),
    );
    data = [
      [
        "Device",
        "Location",
        "Started (UTC)",
        "End (UTC)",
        "Seconds in range",
        "Outcome",
      ],
      ...rows.map((o) => [
        o.device,
        o.site,
        new Date(o.start * 1000).toISOString(),
        o.end ? new Date(o.end * 1000).toISOString() : "",
        o.seconds,
        o.recovered ? "Recovered" : o.end ? "Closed" : "Active",
      ]),
    ];
  } else if (what === "downtime")
    data = [
      ["Device", "Outages", "Device seconds"],
      ...totals().map((d) => [d.name, d.n, d.seconds]),
    ];
  const val = csv
    ? data
        .map((r) =>
          r.map((v) => '"' + String(v).replaceAll('"', '""') + '"').join(","),
        )
        .join("\r\n")
    : JSON.stringify({ mode, ...data }, null, 2);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([val], { type: csv ? "text/csv" : "application/json" }),
  );
  a.download = `NetPulse-${mode}-${what}-${Math.floor(state.at)}.${csv ? "csv" : "json"}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
document.addEventListener("click", async (e) => {
  const t = e.target.closest(
    "button,a,[data-node],tr[data-case],tr[data-inspect],tr[data-select]",
  );
  if (!e.target.closest("nav,#menu") || e.target.closest("nav a")) {
    $("nav").classList.remove("open");
    $("menu").setAttribute("aria-expanded", "false");
  }
  if (!t) return;
  const k = t.dataset;
  if (t.id === "menu") {
    const open = $("nav").classList.toggle("open");
    t.setAttribute("aria-expanded", String(open));
    return;
  }
  if ("close" in k) {
    $("modal").close();
    return;
  }
  if ("retry" in k) return load();
  if (!state) return;
  if (k.mode) {
    $("modal").close();
    switchMode(k.mode);
    return;
  }
  if (t.id === "mode" || t.id === "lab") return showMode();
  if (t.id === "find") return findDevices();
  if (t.id === "bell") return openEvents();
  if (t.id === "profile")
    return dialog(
      "NetPulse · Operator",
      `<p>${mode === "demo" ? "Training lab · simulated failures" : "Live network · last update " + fmt(state.at)}</p><div class="action-list">
 <button id="modeSwitch">${ic("radio")}Data source</button><button id="refresh">${ic("refresh-cw")}Refresh now</button>
 <button id="guide">${ic("circle-help")}Monitoring guide</button>${offline ? "" : '<a class="btn" href="/">Original event dashboard ↗</a><a class="btn" href="/demo">Original simulator ↗</a>'}</div>`,
    );
  if (t.id === "modeSwitch") return showMode();
  if (t.id === "guide")
    return dialog(
      "Monitoring guide",
      "<p>Monitor only individual private addresses you have permission to use. In Windows, run ipconfig to find your active IPv4 address and gateway. Add the gateway first to show dependencies.</p><p>After three timeouts NetPulse reports Down. A successful response restores Online. An inactive collector or failed check can give Unknown. A blocked Ping does not prove a hardware failure.</p><p>Confidence weighs downstream coverage at 80% and alert timing at 20%. Verify physical links before taking action. The training lab replays a simulated incident. Exported reports may contain internal addresses.</p>",
    );
  if (t.id === "notify") {
    if (localStorage.pulseAlerts === "yes") localStorage.pulseAlerts = "no";
    else if (
      window.Notification &&
      (await Notification.requestPermission()) === "granted"
    )
      localStorage.pulseAlerts = "yes";
    else {
      t.textContent = "Blocked · review browser permissions";
      return;
    }
    return openEvents();
  }
  if (t.id === "refresh") {
    $("modal").close();
    return load();
  }
  if ("add" in k) {
    if (mode === "demo" && !offline) {
      await switchMode("live");
      if (!state) return;
    }
    return deviceForm();
  }
  if (k.edit) return deviceForm(view.get(k.edit));
  if (k.retire) return retire(view.get(k.retire));
  if (k.focus) {
    focusNode = k.focus;
    hostGroups = false;
    zoom = 1;
    go("topology");
    return;
  }
  if ("deselect" in k) {
    selected = "";
    return render();
  }
  if (k.zoom) return changeZoom(k.zoom);
  if ("expand" in k) return go("topology");
  if (k.export) return download(k.export);
  if (t.id === "print") return window.print();
  if (t.id === "filters") return showFilters();
  if ("clear" in k) {
    $("modal").close();
    resetFilters();
    return render();
  }
  if ("tab" in k) {
    tab = k.tab;
    pn = 1;
    selected = null;
    return render();
  }
  if ("num" in k) {
    if (k.list === "devices") {
      pn = +k.num;
      selected = null;
    } else ipn = +k.num;
    return render();
  }
  if (k.sort) {
    descending = k.sort === sortKey ? !descending : false;
    sortKey = k.sort;
    selected = null;
    pn = 1;
    return render();
  }
  if ("node" in k) {
    const n = plot.nodes[+k.node];
    return n.group ? findDevices(n.group, n.text) : inspect(n.d.name);
  }
  const row = t.closest("[data-select],[data-case],[data-inspect]");
  if (row) {
    if (row.dataset.select) return selectDevice(row.dataset.select);
    if ("case" in row.dataset) return outage(+row.dataset.case);
    return inspect(row.dataset.inspect);
  }
  if (t.id === "play") {
    if (playing) {
      stop();
      return render();
    }
    if (tick >= 60 || startAtBeginning) tick = 0;
    startAtBeginning = false;
    playing = setInterval(() => {
      tick++;
      if (tick >= 60) stop();
      load();
    }, 1000);
    return load();
  }
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.id === "scenario" || t.id === "labscenario") {
    stop();
    scenario = scenarios.indexOf(t.value);
    tick = 35;
    startAtBeginning = true;
    selected = null;
    $("modal").close();
    load();
  }
  if (t.id === "site") {
    scope = t.value;
    resetFilters();
    first = true;
    load();
  }
  if (t.id === "hours") {
    hours = +t.value;
    first = true;
    load();
  }
  if (t.id === "group") {
    hostGroups = t.checked;
    render();
  }
  if (t.id === "type") {
    type = t.value;
    pn = 1;
    selected = null;
    render();
  }
  if (t.id === "outcome") {
    itab = t.value;
    ipn = 1;
    render();
  }
});
document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.id === "filter") {
    filter = t.value;
    selected = null;
    pn = 1;
    render();
  }
  if (t.id === "ifilter") {
    ifilter = t.value;
    ipn = 1;
    render();
  }
  if (t.id === "time") {
    stop();
    startAtBeginning = false;
    tick = +t.value;
    if (dragRange) {
      t.style.setProperty("--pct", (tick / 60) * 100 + "%");
      $("timer").value = splitTime(tick) + " / 01:00";
      hydrate(demo());
      paintGraph();
    } else load();
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("modal").open) {
    e.preventDefault();
    $("modal").close();
    return;
  }
  if (e.key === "Escape" && $("nav").classList.contains("open"))
    $("menu").click();
  if (e.key === "/" && !$("modal").open && !e.target.closest("input,select")) {
    e.preventDefault();
    $("find").click();
  }
  if (["Enter", " "].includes(e.key) && e.target.closest("[data-node]")) {
    e.preventDefault();
    e.target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  }
});
for (const ev of ["mouseover", "mouseout", "focusin", "focusout"])
  document.addEventListener(ev, (e) => {
    if (!e.target.closest(".zone")) return;
    const tip = e.target.closest(".plot").querySelector("output");
    tip.textContent = e.target.getAttribute("aria-label");
    tip.hidden = ev.endsWith("out");
  });
document.addEventListener("pointerdown", (e) => {
  if (e.target.id === "time") dragRange = true;
});
for (const ev of ["pointerup", "pointercancel"])
  window.addEventListener(ev, () => {
    if (dragRange) {
      dragRange = false;
      load();
    }
  });
let layoutTimer;
window.addEventListener("resize", () => {
  clearTimeout(layoutTimer);
  layoutTimer = setTimeout(() => {
    if (state) paintGraph();
  }, 80);
});
load();
if (!offline)
  setInterval(() => {
    if (mode === "live" && !loading && !document.hidden) load();
  }, 6000);
