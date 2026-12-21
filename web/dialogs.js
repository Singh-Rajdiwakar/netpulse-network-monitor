function openModal(body, key = "") {
  const modal = $("modal");
  modal.className = key;
  $("content").innerHTML = body;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
const closeBtn = () => btn("x", "Close", 'class="bare" data-close');
function dialog(title, content) {
  openModal(
    `<div class="row"><h2 id="modalTitle">${esc(title)}</h2>${closeBtn()}</div>${content}`,
  );
}
function showMode() {
  dialog(
    "Data source",
    `<div class="action-list">
 ${offline ? "" : `<button data-mode="live" class="${mode === "live" ? "chosen" : ""}">${ic("radio")}Live network · authorized devices</button>`}
 <button data-mode="demo" class="${mode === "demo" ? "chosen" : ""}">${ic("flask-conical")}Simulator · Training lab</button></div>
 <p>${offline ? "Offline preview. New devices are saved in this browser as unmonitored examples. Open the installed console for real checks." : "Live monitoring uses the collector. Simulator activity is isolated from your device history."}</p>
 ${mode === "demo" ? choose("labscenario", "Outage scenario", scenarios, scenarios[scenario]) : ""}`,
  );
}
function openEvents() {
  dialog(
    "Notifications",
    mode === "demo"
      ? "<p>Simulated activity only.</p>" + activity(250)
      : `<p>Desktop alerts require a trusted HTTPS certificate, browser permission and this tab open.</p><button id="notify">${ic("bell")} ${localStorage.pulseAlerts === "yes" ? "Disable" : "Enable"} desktop alerts</button>${activity(250)}`,
  );
  $("bell").classList.remove("unread");
}
function results(ds) {
  return (
    ds
      .map(
        (d) =>
          `<button class="result" data-inspect="${d.name}">${art(hardwareName(d), d.state, 42)}<span>${d.name}<small>${d.ip}</small></span>${status(d.state)}</button>`,
      )
      .join("") || "<p>No matching devices.</p>"
  );
}
function findDevices(list = state.devices, title = "Find a device") {
  dialog(
    title,
    `<div class="spaced">${searchbar("query", "Device, IP address or location", "")}</div><div id="matches"></div>`,
  );
  const input = $("query");
  input.oninput = () => {
    $("matches").innerHTML = results(list.filter((d) => match(d, input.value)));
  };
  input.oninput();
  input.focus();
}
function inspect(n) {
  const d = view.get(n);
  if (!d) return message("Device is outside this view.");
  openModal(`<div class="detail">${details(d, true)}</div>`);
}
function showFilters() {
  dialog(
    "Device filters",
    `<form id="more" class="spaced"><label>Check method${choose("method", "Method", [["", "All methods"], ...new Set(state.devices.map((d) => d.method))], method)}</label><label>Upstream device${choose("parent", "Upstream", [["", "All devices"], ...[...children.keys()].filter(Boolean)], parent)}</label><div class="foot"><button type="button" data-clear>Reset</button><button class="primary">Apply</button></div></form>`,
  );
  $("more").onsubmit = (e) => {
    e.preventDefault();
    method = $("method").value;
    parent = $("parent").value;
    pn = 1;
    selected = null;
    $("modal").close();
    render();
  };
}
function outage(i) {
  const o = state.outages[i];
  dialog(
    o.device + " · Outage",
    `<p>${esc(o.site)}</p><div class="props"><div class="row">Started <b>${timeLabel(o.start)}</b></div><div class="row">Ended <b>${o.end ? timeLabel(o.end) : "Active"}</b></div><div class="row">Duration in range <b>${duration(o.seconds)}</b></div></div>${view.has(o.device) ? `<button class="spaced" data-inspect="${o.device}">Inspect device ${ic("arrow-up-right")}</button>` : ""}`,
  );
}
function validPrivate(ip) {
  const n = ip.split(".").map(Number);
  return (
    n.length === 4 &&
    n.join(".") === ip &&
    n.every((x) => Number.isInteger(x) && x >= 0 && x <= 255) &&
    n[3] >= 1 &&
    n[3] <= 254 &&
    (n[0] === 10 ||
      (n[0] === 172 && n[1] >= 16 && n[1] <= 31) ||
      (n[0] === 192 && n[1] === 168))
  );
}
function storePreview(list) {
  localStorage.netpulseLab = JSON.stringify(list);
  additions = list;
}
async function saveDevice(d, item, button) {
  button.disabled = true;
  try {
    if (offline) {
      const others = additions.filter((a) => a.name !== d.name);
      if (item) {
        if (
          state.devices.some(
            (a) =>
              a.name !== d.name && (a.name === item.name || a.ip === item.ip),
          )
        )
          throw Error("Choose a unique device name and IP address.");
        if (descendants(item.name).some((a) => a.name === item.parent))
          throw Error("This link would form a cycle.");
        others.push({
          name: item.name,
          ip: item.ip,
          site: item.site,
          parent: item.parent,
          kind: item.kind,
        });
      } else if (children.has(d.name))
        throw Error("Move downstream devices first.");
      storePreview(others);
    } else {
      const url =
        "/console/inventory" +
        (item ? "" : "/" + encodeURIComponent(d.name)) +
        "?revision=" +
        (d.revision || 0);
      const res = await fetch(url, {
        method: item ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json", "X-Pulse": "console" },
        body: item ? JSON.stringify(item) : undefined,
      });
      if (!res.ok) {
        const detail = (await res.json()).detail;
        throw Error(
          typeof detail === "string"
            ? detail
            : "Check the name, location and profile fields.",
        );
      }
    }
    $("modal").close();
    resetFilters();
    if (item && scope && scope !== item.site) scope = "";
    if (item) {
      selected = item.name;
      focusNode = item.name;
    }
    await load();
    if (item && page === "devices") render();
    message(
      !item
        ? "Device retired"
        : offline
          ? "Saved in this preview · no checks sent"
          : "Device saved · awaiting first check",
    );
  } catch (e) {
    if ($("formError")) $("formError").textContent = e.message;
    else message(e.message);
  } finally {
    button.disabled = false;
  }
}
function retire(d) {
  dialog(
    "Retire " + d.name + "?",
    `<p>${offline ? "Remove this device from the offline example." : "Monitoring will stop. History is retained and the name stays reserved."}</p><div role="alert" id="formError"></div><div class="foot"><button data-close>Cancel</button><button class="danger" id="confirm">Retire device</button></div>`,
  );
  $("confirm").onclick = () => saveDevice(d, null, $("confirm"));
}
function deviceForm(d = {}) {
  const edit = !!d.name;
  const field = (label, key, icon, value, more = "") =>
    `<label>${label}<span class="field">${ic(icon)}<input name="${key}" value="${esc(value)}" ${more}></span></label>`;
  const select = (label, key, icon, opts, v) =>
    `<label>${label}<span class="field">${ic(icon)}<select name="${key}">${options(opts, v)}</select>${ic("chevron-down")}</span></label>`;
  openModal(
    `<div class="row"><div class="dialog-title"><span class="art-plus">${art("router", "Up", 96)}${ic(edit ? "pencil" : "plus")}</span><h2 id="modalTitle">${edit ? "Edit" : "Add"} device</h2></div>${closeBtn()}</div>
 <p>Only add a private IP address you have permission to monitor.</p>
 <form id="deviceForm"><div class="pair">
 ${field("Device name", "name", "tag", d.name, 'required maxlength="32" placeholder="Office-Router" ' + (edit ? "readonly" : ""))}
 ${field("Private IPv4", "ip", "monitor", d.ip, 'required placeholder="192.168.1.1" inputmode="decimal"')}</div>
 <div class="pair">${field("Location", "site", "map-pin", d.site || scope || "Local", 'required maxlength="40" list="locations"')}${select("Type", "kind", "router", kinds, d.kind)}</div>
 <datalist id="locations">${options(state.sites)}</datalist>
 ${select("Upstream device", "parent", "network", [["", "Independent"], ...state.parents.filter((n) => n !== d.name)], d.upstream || d.parent)}
 ${select("Check method", "method", "activity", offline ? ["Ping"] : ["Ping", "SNMPv3"], d.method)}
 <div id="snmp" hidden><div class="pair">${field("SNMPv3 user", "user", "tag", d.user)}${field("Profile alias", "credential", "shield-check", d.credential, 'placeholder="HQ"')}</div><small>Configure HQ_AUTH and HQ_PRIV in snmp.env. Use the alias only here.</small></div>
 <label class="check"><input type="checkbox" required name="authorized">I have permission to monitor this device.</label>
 ${offline ? "<small>Offline preview · saved locally, no network checks sent.</small>" : ""}
 <div id="formError" class="fault" role="alert"></div><div class="foot"><button type="button" data-close>Cancel</button><button class="primary" id="saveDevice">Save device</button></div></form>`,
    "form",
  );
  const form = $("deviceForm");
  const update = () => {
    const on = form.elements.method.value === "SNMPv3";
    $("snmp").hidden = !on;
    for (const input of $("snmp").querySelectorAll("input")) {
      input.disabled = !on;
      input.required = on;
    }
  };
  update();
  form.elements.method.onchange = update;
  form.onsubmit = (e) => {
    e.preventDefault();
    const item = Object.fromEntries(new FormData(form));
    item.authorized = form.elements.authorized.checked;
    for (const k of ["name", "site", "ip"]) item[k] = item[k].trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/.test(item.name))
      return ($("formError").textContent =
        "Start with a letter or digit. Use only letters, digits, underscores and hyphens.");
    if (!/^[A-Za-z0-9][A-Za-z0-9 _-]{0,39}$/.test(item.site))
      return ($("formError").textContent =
        "Use letters, digits, spaces or hyphens in the location.");
    if (!validPrivate(item.ip))
      return ($("formError").textContent =
        "Use a private host address ending in 1–254. In Windows run ipconfig and check Wi-Fi IPv4 Address or Default Gateway.");
    saveDevice(d, item, $("saveDevice"));
  };
  form.elements[edit ? "ip" : "name"].focus();
}
