function controls(full) {
  return `<div class="controls">${full ? `<label class="toggle">Group hosts<input type="checkbox" id="group" ${hostGroups ? "checked" : ""}></label>` : ""}
 ${btn("minus", "Zoom out", 'data-zoom="out"') + btn("plus", "Zoom in", 'data-zoom="in"') + btn("maximize", full ? "Fit to view" : "Expand topology", full ? 'data-zoom="fit"' : "data-expand")}</div>`;
}
function topology(full) {
  const c = counts(),
    g = state.groups[0];
  const header = full
    ? `<div class="legend"><h2>${c.total} devices</h2><span>${dot("Up")}${c.up} online</span><span>${dot("Down")}${c.down} down</span>${c.unknown ? `<span>${dot("Unknown")}${c.unknown} unknown</span>` : ""}</div>`
    : "<h2>Network topology</h2>";
  return `<section class="map ${full ? "full" : "mini"}"><div class="row">${header}${view.size ? controls(full) : ""}</div>
 <div id="viewport" tabindex="0" aria-label="Device graph. Drag or scroll to pan.">${view.size ? "" : empty("No devices yet", "Add a device, then choose it as the upstream link for its children.", addButton())}</div>
 ${full ? `<div class="mapstatus align">${g ? `<span class="alert">${ic("triangle-alert")}</span><button class="link" data-inspect="${esc(g.root)}">${esc(g.root)} down</button> · ${g.affected.length} downstream devices affected` : c.unknown ? ic("info") + " Waiting for observations from " + c.unknown + " devices" : c.total ? ic("circle-check") + " All reporting devices are online" : "Awaiting first observation"}</div>` : replay(true)}
 </section>`;
}
function arrange(w, h) {
  let nodes = [],
    edges = [],
    focus = state.groups[0]?.root;
  const add = (
    d,
    x,
    y,
    size,
    icon = hardwareName(d),
    text = d.name,
    group = null,
  ) => {
    const node = {
      d,
      x,
      y,
      size,
      icon,
      text,
      group,
      origin: d.name === focus && !group,
    };
    nodes.push(node);
    return node;
  };
  const connect = (a, b, vertical = true) => {
    const bad = b.d.state === "Down",
      unk = b.d.state === "Unknown";
    let path;
    let ax = a.x,
      ay = a.y,
      bx = b.x,
      by = b.y;
    if (vertical) {
      ay += a.size * 0.305 + 30;
      by -= b.size * 0.286;
      const mid = (ay + by) / 2,
        dir = bx < ax ? -1 : 1,
        r = Math.max(0, Math.min(15, Math.abs(ax - bx) / 2, (by - ay) / 2));
      path =
        ax === bx
          ? `M${ax} ${ay}V${by}`
          : `M${ax} ${ay}V${mid - r}Q${ax} ${mid} ${ax + r * dir} ${mid}H${bx - r * dir}Q${bx} ${mid} ${bx} ${mid + r}V${by}`;
    } else {
      ax += a.size * 0.49;
      bx -= b.size * 0.465;
      const m = (ax + bx) / 2;
      path = `M${ax} ${ay}C${m} ${ay},${m} ${by},${bx} ${by}`;
    }
    edges.push({ ax, ay, bx, by, path, bad, unk, id: b.d.name });
  };
  const mini = page === "overview",
    roots = children.get("") || [];
  if (mini && mode === "demo" && !additions.length) {
    const phone = w < 580;
    const root = roots[0],
      base = add(
        root,
        phone ? w * 0.5 : w * 0.103,
        phone ? 28 : h * 0.512,
        phone ? 80 : Math.min(132, w * 0.123),
        "core",
      );
    (children.get(root.name) || []).forEach((d, i) => {
      const y = ((i + 0.5) * h) / 3,
        sw = children.get(d.name) || [],
        hosts = sw.flatMap((v) => children.get(v.name) || []);
      const center = (w * (i + 0.5)) / 3;
      const r = add(
        d,
        phone ? center : w * 0.38,
        phone ? h * 0.335 : y,
        phone ? 66 : Math.min(104, w * 0.09),
      );
      connect(base, r, phone);
      function aggregate(items, x, icon, noun, size) {
        const chosen = items.find((v) => v.state === "Down") || items[0];
        return add(
          chosen,
          phone ? center : w * x,
          phone ? (noun === "hosts" ? h * 0.88 : h * 0.61) : y,
          phone ? 72 : size,
          icon,
          items.length + " " + noun,
          items,
        );
      }
      const s = aggregate(
        sw,
        0.628,
        "stack",
        "switches",
        Math.min(97, w * 0.09),
      );
      const e = aggregate(
        hosts,
        0.857,
        "screens",
        "hosts",
        Math.min(126, w * 0.116),
      );
      connect(r, s, phone);
      connect(s, e, phone);
    });
    return { nodes, edges, w, h };
  }
  // Use an iterative postorder layout, so deep chains need no recursive calls.
  const groups = mini || hostGroups;
  const stack = roots
      .slice()
      .reverse()
      .map((d) => ({ d, depth: 0 })),
    order = [];
  let deepest = 0,
    leaves = 0;
  while (stack.length) {
    const row = stack.pop();
    order.push(row);
    deepest = Math.max(deepest, row.depth);

    let kids = row.group ? [] : children.get(row.d.name) || [],
      bundled = [];
    if (groups && kids.length > 1) {
      const hosts = kids.filter(
        (d) => !children.has(d.name) && ["Server", "Laptop"].includes(d.kind),
      );
      if (hosts.length > 1) {
        const hs = new Set(hosts);
        kids = kids.filter((d) => !hs.has(d));
        bundled = [
          {
            d:
              hosts.find((d) => d.state === "Down") ||
              hosts.find((d) => d.state === "Unknown") ||
              hosts[0],
            group: hosts,
            depth: row.depth + 1,
          },
        ];
      }
    }
    row.kids = kids.map((d) => ({ d, depth: row.depth + 1 })).concat(bundled);
    if (!row.kids.length) row.slot = leaves++;
    for (let i = row.kids.length - 1; i >= 0; i--) stack.push(row.kids[i]);
  }
  for (let j = order.length - 1; j >= 0; j--) {
    const r = order[j];
    if (r.kids.length) r.slot = (r.kids[0].slot + r.kids.at(-1).slot) / 2;
  }
  const dense = leaves > 6;
  const spacing = mode === "demo" ? 105 : 164;
  w = Math.max(w, leaves * spacing);
  const big = mode === "demo" && deepest === 3 && groups;
  h = Math.max(h, (deepest + 1) * (dense ? 128 : 143));
  const scale = Math.min(1.15, Math.max(0.84, w / 1510));
  const top = big ? 55 : Math.max(52, (h - deepest * 145) / 2 - 8);
  for (const r of order) {
    const size =
      (r.depth === 0 && roots.length === 1
        ? 139
        : r.depth <= 1 && !dense
          ? 106
          : r.depth === 1
            ? 104
            : 86) * (big ? scale : 1);
    const x = ((r.slot + 0.5) * w) / leaves;
    const y = big
      ? [0.088, 0.351, 0.62, 0.865][r.depth] * h
      : deepest
        ? top + (r.depth * (h - 70 - top)) / deepest
        : h / 2 - 10;
    r.node = add(
      r.d,
      x,
      y,
      r.group ? 93 : size,
      r.group ? "hosts" : big && r.depth === 0 ? "router" : hardwareName(r.d),
      r.group ? r.group.length + " hosts" : r.d.name,
      r.group,
    );
    if (r.depth === 1 && big) r.node.router = true;
  }
  for (const r of order) for (const k of r.kids) connect(r.node, k.node);
  return { nodes, edges, w, h };
}
let plot, pan, drawFrame;
function paintGraph(reset = false) {
  const vp = $("viewport");
  if (!vp || !view.size) return;
  const key = [mode, page, scope, hostGroups].join("|");
  const fresh = key !== graphKey;
  if (fresh) {
    graphKey = key;
    zoom = 1;
  }
  const width = vp.clientWidth,
    height = vp.clientHeight;
  const old = pan || [0, 0];
  plot = arrange(width, height);
  const fit = Math.min(1, width / plot.w, height / plot.h);
  if (reset) zoom = fit;
  else zoom = Math.min(3, Math.max(zoom, Math.min(fit, 0.5)));
  const svgWidth = plot.w * zoom,
    svgHeight = plot.h * zoom;
  vp.innerHTML = `<svg class="world" width="${svgWidth}" height="${svgHeight}" viewBox="0 0 ${plot.w} ${plot.h}" aria-label="Network dependency graph"></svg>`;
  const svg = vp.firstElementChild;
  const center =
    plot.nodes.find((n) => n.d.name === focusNode) ||
    plot.nodes.find((n) => n.origin) ||
    plot.nodes[0];
  if (fresh || focusNode || reset) {
    vp.scrollTo(center.x * zoom - width / 2, center.y * zoom - height / 2);
    focusNode = "";
  } else vp.scrollTo(...old);
  const virtual = plot.nodes.length > 250;
  function paint() {
    pan = [vp.scrollLeft, vp.scrollTop];
    const l = pan[0] / zoom - 140,
      r = (pan[0] + width) / zoom + 140,
      t = pan[1] / zoom - 120,
      b = (pan[1] + height) / zoom + 120;
    const lines = plot.edges.filter(
      (e) =>
        !virtual ||
        (Math.max(e.ax, e.bx) >= l &&
          Math.min(e.ax, e.bx) <= r &&
          Math.max(e.ay, e.by) >= t &&
          Math.min(e.ay, e.by) <= b),
    );
    const links = lines
      .sort((a, b) => Number(a.bad) - Number(b.bad))
      .map(
        (e) =>
          `<path class="wire ${e.bad ? "bad" : e.unk ? "stale" : ""}" data-end="${esc(e.id)}" d="${e.path}"/>`,
      )
      .join("");
    let html = "";
    plot.nodes.forEach((n, i) => {
      if (virtual && (n.x < l || n.x > r || n.y < t || n.y > b)) return;
      const y = n.size * 0.3 + 20,
        caption = n.text.length > 16 ? n.text.slice(0, 13) + "…" : n.text;
      const alert = n.origin && page === "overview";
      const badge = n.router && n.origin;
      const title = esc(n.text) + " · " + label(n.d.state);
      html += `<g transform="translate(${n.x} ${n.y})" tabindex="0" role="button" data-node="${i}" data-name="${esc(n.d.name)}" aria-label="${title}" class="node t-${n.d.state} ${n.group ? "bundle" : ""}">
     <title>${title}</title><rect class="focusbox" x="${-n.size / 2 - 3}" y="${-n.size * 0.31 - 4}" rx="7" width="${n.size + 6}" height="${n.size * 0.62 + 8}"/>
     <use class="unit" href="#hw-${n.icon}" x="${-n.size / 2}" y="${-n.size * 0.3125}" width="${n.size}" height="${n.size * 0.625}"/>
     ${alert ? `<g transform="translate(${n.size * 0.42},${-n.size * 0.28})"><path d="M-14 11L0 -14L14 11Z" fill="var(--red)" stroke="var(--bg)" stroke-width="2"/><path d="M0 -5V3M0 6V8" stroke="#25171b" stroke-width="2.4"/></g>` : ""}
     <text class="netlabel ${n.router ? "strong" : ""}" x="${badge ? -24 : 0}" y="${y}">${esc(caption)}</text>
     ${n.router ? (badge ? `<g transform="translate(26 ${y - 17})"><rect fill="#422a28" stroke="#954c41" width="59" height="23" rx="7"/><text x="29" y="17" fill="var(--red)">Down</text></g><use href="#i-triangle-alert" x="-96" y="${y - 18}" width="21" height="21" stroke="var(--red)" fill="none" stroke-width="2"/>` : `<circle cx="-58" cy="${y - 6}" r="6.5" fill="var(--tone)"/>`) : ""}
     </g>`;
    });
    svg.innerHTML = links + html;
  }
  paint();
  vp.onscroll = () => {
    pan = [vp.scrollLeft, vp.scrollTop];
    if (virtual) {
      cancelAnimationFrame(drawFrame);
      drawFrame = requestAnimationFrame(() => {
        if (svg.isConnected) paint();
      });
    }
  };
  let drag;
  vp.onpointerdown = (e) => {
    if (
      e.pointerType === "touch" ||
      e.button !== 0 ||
      e.target.closest(".node")
    )
      return;
    drag = [vp.scrollLeft + e.clientX, vp.scrollTop + e.clientY];
    vp.setPointerCapture(e.pointerId);
  };
  vp.onpointermove = (e) => {
    if (drag) vp.scrollTo(drag[0] - e.clientX, drag[1] - e.clientY);
  };
  vp.onlostpointercapture = () => (drag = null);
  vp.onmouseover = vp.onfocusin = (e) => {
    svg.querySelectorAll(".lit").forEach((p) => p.classList.remove("lit"));
    let n = e.target.closest(".node")?.dataset.name;
    while (n) {
      svg
        .querySelector('[data-end="' + CSS.escape(n) + '"]')
        ?.classList.add("lit");
      n = view.get(n)?.parent;
    }
  };
  vp.onmouseout = vp.onfocusout = () =>
    svg.querySelectorAll(".lit").forEach((p) => p.classList.remove("lit"));
}
function changeZoom(k) {
  const v = $("viewport"),
    before = zoom;
  if (k === "fit") return paintGraph(true);
  zoom = Math.max(
    Math.min(0.5, v.clientWidth / plot.w, v.clientHeight / plot.h),
    Math.min(3, zoom * (k === "in" ? 1.25 : 0.8)),
  );
  pan = [
    ((v.scrollLeft + v.clientWidth / 2) * zoom) / before - v.clientWidth / 2,
    ((v.scrollTop + v.clientHeight / 2) * zoom) / before - v.clientHeight / 2,
  ];
  paintGraph();
}
