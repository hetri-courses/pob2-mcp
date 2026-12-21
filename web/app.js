import { equipment } from "./equipment.js";
let art, icons, unmount;
const $ = (s) => document.querySelector(s),
  app = $("#app"),
  modal = $("#modal"),
  editor = $("#editor");
const esc = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const fmt = (v) =>
  v == null
    ? "—"
    : Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 });
const rate = (v) =>
  v == null ? "—" : Math.abs(v) >= 1e6 ? fmt(v / 1e6) + "M" : fmt(v);
const signed = (v) => (v == null ? "—" : (v > 0 ? "+" : "") + fmt(v));
const time = (v) =>
  new Date(v).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
const duration = (ms) =>
  ms == null
    ? "—"
    : Math.floor(ms / 60000) +
      ":" +
      String(Math.floor(ms / 1000) % 60).padStart(2, "0");
const dt = (v) =>
  new Date(v - new Date(v).getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 19);
const button = (id, text, c = "", value = "") =>
  `<button type="button" data-do="${id}" data-value="${esc(value)}" class="${c}">${esc(text)}</button>`;
const metric = (k, v, n, c = "") =>
  `<div class="metric"><div class="label">${esc(k)}</div><div class="big ${c}">${esc(v)}</div><small>${esc(n)}</small></div>`;
const kv = (k, v, c = "") =>
  `<div class="kv"><span class="muted">${esc(k)}</span><b class="${c}">${esc(v)}</b></div>`;
const field = (k, label, v = "", type = "text", attrs = "") =>
  `<label>${esc(label)}<input name="${esc(k)}" type="${type}" value="${esc(v)}" ${attrs}></label>`;
const check = (k, label, v) =>
  `<label><input type="checkbox" name="${k}" ${v ? "checked" : ""}> ${label}</label>`;
const options = (arr, v) =>
  arr
    .map((x) => `<option ${x === v ? "selected" : ""}>${esc(x)}</option>`)
    .join("");
const table = (heads, rows) =>
  `<div class="scroll"><table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
const heading = (k, title, act) =>
  `<div class="row heading"><div><div class="label accent">${esc(k)}</div><h1>${esc(title)}</h1></div><div class="row">${act}</div></div>`;
let state,
  page = "maps",
  current,
  draft,
  ref,
  action,
  toastTimer,
  working = false,
  last = "",
  tab = "Gear",
  nodes,
  filter = "All",
  toolOutput = "";
async function api(op, data = {}) {
  const response = await fetch("/api/" + op, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const json = await response.json();
  if (!response.ok) throw Error(json.error);
  return json;
}
function toast(msg, persist = false) {
  const t = $("#toast");
  t.hidden = false;
  t.textContent = msg;
  clearTimeout(toastTimer);
  if (!persist) toastTimer = setTimeout(() => (t.hidden = true), 5500);
}
function form(title, html, callback, btn = "Save") {
  $("#fields").innerHTML =
    `<h2>${esc(title)}</h2>` + html + '<p id="error" class="bad"></p>';
  $("#submit").textContent = btn;
  action = callback;
  modal.showModal();
}
editor.onsubmit = async (e) => {
  e.preventDefault();
  $("#submit").disabled = true;
  try {
    await action(Object.fromEntries(new FormData(editor)));
    modal.close();
  } catch (e) {
    $("#error").textContent = e.message;
  } finally {
    $("#submit").disabled = false;
  }
};
async function save(op, data) {
  state = await api(op, data);
  await render();
}
function settings() {
  const s = state.settings;
  form(
    "Local settings",
    field("log", "Full path to Client.txt", s.log) +
      field(
        "character",
        "Filter level and death notices by character",
        s.character,
      ) +
      field("save", "Optional PoB XML path for refresh", s.save) +
      "<p>Timing comes from area loads in the log. The character filter only applies to named notices. Start a new session when switching characters. Changes to the XML are flagged for review.</p>",
    (v) => save("settings", v),
  );
}
function edit(key) {
  const r = state.rows.find((x) => x.key === key);
  if (!r)
    return toast(
      "Enter a map first, or check the Client.txt path in Settings.",
    );
  form(
    r.name + "  •  Area " + r.level,
    `<p>${new Date(r.start).toLocaleString()} · Enter cumulative XP. The previous map’s end carries forward.</p>
    <div class="inline">${field("before", "Starting XP", r.before)}${field("after", "Ending XP", r.after)}</div>
    <div class="inline">${field("deaths", "Deaths", r.deaths, "number", "min=0 required") + field("spent", "Stones used", r.spent, "number", "min=0 required") + field("gained", "Usable returns", r.gained, "number", "min=0")}</div>
    ${field("mechanic", "Route", r.mechanic, "text", 'list="routes"')}<datalist id="routes">${options(["Ordinary", "Surface Abyss", "Abyssal Depths", "Expedition", "Essences", "Breach", "Tower"])}</datalist>
    ${field("notes", "Tier, modifiers or interruptions", r.notes)}
    ${field("opened", "Optional map opening time", r.opened ? dt(r.opened) : "", "datetime-local", "step=1")}
    ${field("ready", "Ready to open next map", r.ready ? dt(r.ready) : "", "datetime-local", "step=1")}
    <small>Leave times blank for automatic load-to-load timing. For precise cycles, enter both times.</small>`,
    (v) =>
      save("record", {
        ...v,
        key,
        deaths: +v.deaths,
        spent: +v.spent,
        gained: v.gained === "" ? "" : +v.gained,
        opened: v.opened ? +new Date(v.opened) : null,
        ready: v.ready ? +new Date(v.ready) : null,
      }),
  );
}
function chart(rows) {
  const data = rows.filter((r) => r.ms).slice(-14);
  if (!data.length)
    return "<p>Complete two map entries to see your first cycle here.</p>";
  const h = 140,
    max = Math.max(...data.map((r) => r.ms)),
    w = 620 / Math.max(6, data.length);
  return `<svg class="chart" viewBox="0 0 680 184" role="img" aria-label="Time in maps and hideout">
    ${[0, 0.5, 1].map((t) => `<text x="0" y="${156 - h * t}">${duration(max * t)}</text><path d="M47 ${152 - t * h}H678" stroke="#364348" stroke-dasharray="3 5"/>`).join("")}
    ${data
      .map((r, i) => {
        const m = ((r.ms - r.town) / max) * h,
          t = (r.town / max) * h,
          x = 53 + w * i;
        return `<g><title>${esc(r.name)} · ${duration(r.ms)}</title><rect x="${x}" y="${152 - m}" width="${w * 0.7}" height="${m}" rx="3" fill="#67c5af"/><rect x="${x}" y="${152 - t - m}" width="${w * 0.7}" height="${t}" rx="3" fill="#d2a66f"/><text x="${x + w * 0.35}" text-anchor="middle" y="175">${time(r.start)}</text></g>`;
      })
      .join("")}</svg>`;
}
function mapping() {
  const { rows, totals: t, rolling, level } = state,
    r = rows.at(-1);
  const byRoute = new Map();
  for (const v of rows.filter((x) => x.rate != null)) {
    const k = v.mechanic + " · " + v.level;
    const group = byRoute.get(k) ?? { count: 0, xp: 0, ms: 0, deaths: 0 };
    group.count++;
    group.xp += v.xp;
    group.ms += v.ms;
    group.deaths += v.deaths;
    byRoute.set(k, group);
  }
  const visible = rows
    .filter((x) => filter === "All" || String(x.level) === filter)
    .reverse();
  app.innerHTML =
    heading(
      level
        ? level.name + "  /  Last seen at level " + level.level
        : "Path of Exile 2",
      "Mapping session",
      `<span class="pill ${state.status.startsWith("Watching") ? "good" : "bad"}">${esc(state.status)}</span>` +
        button("session", "New session") +
        button("edit", "+ Record XP", "gold", r?.key),
    ) +
    `<div class="metrics">${metric("Net XP / hour", rate(t.rate), t.rated + " measured cycles", "good") + metric("Last 5 maps", rate(rolling.rate), rolling.rated + " with XP") + metric("Average cycle", duration(t.avg), rows.filter((x) => x.ms).length + " timed maps") + metric("Waystones", signed(t.net), t.stoneCount + " logged · " + t.deaths + " deaths", "accent")}</div>
    <div class="grid"><section class="panel"><div class="row between"><h2>Map cycle time</h2><small><i class="key"></i>Map &nbsp; <i class="key alt"></i>Hideout</small></div>${chart(rows)}</section>
    <section class="panel"><div class="mark"><div class="label">Latest entry</div><h2>${esc(r?.name || "Waiting for a map")}</h2></div>
    ${r ? kv("Area level", r.level) + kv("Entered", time(r.start)) + kv("Returned to town", r.returned ? time(r.returned) : "—") + kv("Starting XP", fmt(r.before), "good") : "<p>Choose a Client.txt log in Settings. No account or build required.</p>"}</section></div>
    <section class="panel"><div class="row between"><h2>Map history</h2><div class="row"><select id="filter" aria-label="Area level">${options(["All", ...new Set(rows.map((x) => String(x.level)))], filter)}</select>${button("history", "Show recent log", "link")}</div></div>
    ${table(
      [
        "Entry",
        "Map",
        "Area",
        "Route",
        "Cycle",
        "Hideout",
        "Net XP",
        "XP / h",
        "Deaths",
        "Stones",
        "",
      ],
      visible.map(
        (x) =>
          `<tr><td>${time(x.start)}</td><td><b title="${esc(x.notes)}">${esc(x.name)}</b></td><td>${x.level}</td><td class="muted">${esc(x.mechanic)}</td><td>${duration(x.ms)}</td><td>${duration(x.town)}</td><td>${signed(x.xp)}</td><td class="${x.rate < 0 ? "bad" : "good"}">${rate(x.rate)}</td><td>${x.deaths}</td><td>${x.gained == null ? "—" : signed(x.gained - x.spent)}</td><td>${button("edit", "Edit", "", x.key)}</td></tr>`,
      ),
    )}
    <small>By default each cycle runs from map load to the next map load. Dashes mean missing data. Enter starting and ending XP on the first run, then only ending XP. Death losses are already included.</small></section>
    <section class="panel"><h2>Route comparison</h2>${
      byRoute.size
        ? table(
            ["Mechanic · area level", "Maps", "Deaths", "Net XP / h"],
            [...byRoute]
              .sort((a, b) => b[1].xp / b[1].ms - a[1].xp / a[1].ms)
              .map(
                ([k, v]) =>
                  `<tr><td>${esc(k)}</td><td>${v.count}</td><td>${v.deaths}</td><td class="good">${rate((v.xp * 3600000) / v.ms)}</td></tr>`,
              ),
          )
        : '<p class="compact">Record XP and a route on each map to compare pooled rates at the same area level.</p>'
    }</section>`;
  $("#filter").onchange = (e) => {
    filter = e.target.value;
    mapping();
  };
}
function ladder() {
  const s = state.ladder.at(-1),
    p = state.projection;
  app.innerHTML =
    heading(
      "Regular SSF  /  Conquerors of Wraeclast",
      "Rank 1,000",
      '<a href="https://pathofexile2.com/ladder/SSF%2520Conquerors%2520of%2520Wraeclast" target="_blank" rel="noreferrer">Official ladder ↗</a>' +
        button("snapshot", "+ Snapshot", "gold"),
    ) +
    `<div class="metrics">${metric("Your XP", fmt(s?.player), "Last snapshot") + metric("Cutoff", fmt(s?.cutoff), "Rank 1,000") + metric("Gap", s?.player != null ? signed(s.cutoff - s.player) : "—", "Positive means behind") + metric("Next 4h gap", signed(p?.gap), "Continuous play estimate", "accent")}</div>
  <section class="panel"><div class="row between"><h2>${esc(state.ladderMode)}</h2><small>${s ? "Last observation · " + new Date(s.at).toLocaleString() : "No observations yet"}</small></div>
  <p>Open the official ladder and scroll to the bottom. Choose + Snapshot and paste the XP or the whole rank 1,000 row. Your XP is optional.</p>
  </section><section class="panel"><h2>Short-window estimate</h2><p>${p ? "Cutoff change of " + signed(p.growth) + " XP per elapsed hour. Your measured pace is " + rate(state.totals.rate) + " XP per played hour." : state.ladder.length < 2 ? "Save two dated cutoffs to see how fast rank 1,000 is moving." : "Cutoff change of " + signed(((s.cutoff - state.ladder.at(-2).cutoff) * 3600000) / (s.at - state.ladder.at(-2).at)) + " XP per elapsed hour. A projection needs your XP at the latest snapshot and a timed map with XP."} Assumes the last two cutoff observations and current pace hold for four hours, capped at level 100. Recheck after changing tiers or leveling.</p>
  ${table(
    ["Local time", "Your XP", "Rank 1,000", "Gap", ""],
    state.ladder
      .slice()
      .reverse()
      .map(
        (v) =>
          `<tr><td>${new Date(v.at).toLocaleString()}</td><td>${fmt(v.player)}</td><td>${fmt(v.cutoff)}</td><td>${v.player == null ? "—" : signed(v.cutoff - v.player)}</td><td>${button("snapshot", "Edit", "link", v.at)} ${button("dropSnap", "Remove", "link", v.at)}</td></tr>`,
      ),
  )}</section>`;
}
const stats = [
  "TotalDPS",
  "AverageDamage",
  "Life",
  "Armour",
  "BlockChance",
  "TotalEHP",
  "Mana",
  "ManaCost",
  "ManaRegen",
  "SpiritUnreserved",
  "EnergyShield",
  "HitChance",
  "CritChance",
  "Speed",
  "FireResist",
  "ColdResist",
  "LightningResist",
  "ChaosResist",
  "PhysicalMaximumHitTaken",
  "MovementSpeedMod",
];
const title = (b) =>
  b
    ? b.build_info.ascendClassName + " · Lv " + b.build_info.level
    : "Import a character";
const nameOf = (g) =>
  g.gems[0]?.nameSpec || g.label || "Socket group " + g.index;
async function preview(name, args = {}, label, id) {
  if (working) return;
  working = true;
  toast("Calculating locally… The first load can take a moment.", true);
  $("#error")?.replaceChildren("Calculating locally…");
  try {
    const response = await api("preview", { name, args, label, id });
    if (response.draft) {
      page = "build";
      draft = response.draft;
      await render();
      window.scrollTo(0, 0);
      toast("Preview ready. Your saved build is unchanged.");
    } else {
      toolOutput = JSON.stringify(response.result, null, 2);
      if ($("#result")) $("#result").textContent = toolOutput;
      if (name === "generate_build_guide") $("#download").hidden = false;
      toast("Calculation finished");
    }
  } catch (e) {
    toast(e.message);
    throw e;
  } finally {
    working = false;
  }
}
function importBuild() {
  form(
    "Import a build",
    `<p>Paste a PoB 2 share code, pobb.in link or XML. If your poe.ninja profile offers a Path of Building code, paste that code here. Use the active 1.0 tree. The original file stays untouched.</p>
    ${field("label", "Snapshot name", "Character import")}
    <label>PoB XML file<input id="upload" type="file" accept=".xml,.txt"></label>
    <label>Code or XML<textarea required name="source" spellcheck="false"></textarea></label>`,
    (data) => preview("import", data),
    "Preview build",
  );
  $("#upload").onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    editor.elements.source.value = await file.text();
    editor.elements.label.value = file.name;
  };
}
function compare() {
  const diff = stats.filter(
    (k) => draft.stats[k] != null || current?.stats[k] != null,
  );
  const links = (g) =>
    JSON.stringify(
      g.gems.map(({ nameSpec, level, quality, enabled, skillId }) => [
        nameSpec,
        level,
        quality,
        enabled,
        skillId,
      ]),
    );
  const changes = [];
  if (current) {
    for (const i of draft.items)
      if (!current.items.some((x) => x.slot === i.slot && x.raw === i.raw))
        changes.push(i.slot + " · " + i.name);
    for (const i of current.items)
      if (!draft.items.some((x) => x.slot === i.slot))
        changes.push("Removed " + i.slot);
    for (const [a, b, sign] of [
      [draft, current, "+"],
      [current, draft, "−"],
    ]) {
      for (const n of a.tree.nodes.filter((x) => !b.tree.nodes.includes(x)))
        changes.push(
          sign +
            " " +
            (nodes?.find((x) => x.id === n)?.name || "Passive") +
            " #" +
            n,
        );
      for (const g of a.skills.groups)
        if (!b.skills.groups.some((x) => links(x) === links(g)))
          changes.push(
            sign +
              " " +
              g.gems
                .map(
                  (v) => v.nameSpec + " " + v.level + " / " + v.quality + "%",
                )
                .join(" · "),
          );
    }
  }
  return `<section class="panel preview"><div class="row between"><h2>Preview · ${esc(draft.label)}</h2><div class="row">${button("discard", "Discard") + button("accept", "Accept snapshot", "gold", draft.id)}</div></div>
    <p>${esc(title(draft))} · ${esc(draft.skills.groups.map(nameOf).join(", "))} · ${draft.tree.nodes.length} nodes · ${draft.items.length} items</p>
    ${changes.length ? `<details><summary>Review equipment, links and passive changes (${changes.length})</summary><pre>${esc(changes.join("\n"))}</pre></details>` : ""}
    ${table(
      ["PoB calculation", "Saved", "Preview", "Change"],
      diff
        .filter(
          (k) =>
            !current ||
            current.stats[k] !== draft.stats[k] ||
            ["TotalDPS", "Life", "BlockChance"].includes(k),
        )
        .map((k) => {
          const a = current?.stats[k],
            b = draft.stats[k],
            d = a == null || b == null ? null : b - a;
          return `<tr><td>${k}</td><td>${fmt(a)}</td><td>${fmt(b)}</td><td class="${d > 0 ? "good" : d < 0 ? "bad" : ""}">${signed(d)}</td></tr>`;
        }),
    )}</section>`;
}
function build() {
  const b = current;
  let html = heading(
    "Local sandbox  /  Tree 1.0",
    title(b),
    (state.settings.save
      ? button("saved", state.changed ? "Review updated file" : "Refresh file")
      : "") +
      (b ? button("export", "Export") : "") +
      button("import", "Import build", "gold"),
  );
  if (state.proposal)
    html += `<div class="panel preview"><h2>Assistant proposal</h2><p>${esc(state.proposal.message)}</p>${state.proposal.stale ? "Based on an older build. " : button("proposal", "Review")} ${button("reject", "Dismiss")}</div>`;
  if (draft) html += compare();
  if (!b) {
    app.innerHTML =
      html +
      (draft
        ? ""
        : `<div class="panel"><h2>Start with your character</h2><p>Paste a share code or load a saved XML. You can test changes and keep up to 20 snapshots here. The game and original build file are never edited.</p>${button("import", "Select a build")}</div>`);
    return;
  }
  const s = b.stats;
  html += `<div class="metrics">${metric("PoB Total DPS", fmt(s.TotalDPS), nameOf(b.skills.groups.find((g) => g.index === b.skills.mainSocketGroup) || { gems: [], label: "Main skill" }), "good") + metric("Average damage", fmt(s.AverageDamage), "Selected skill") + metric("Life", fmt(s.Life), fmt(s.Armour) + " armour") + metric("Effective HP", fmt(s.TotalEHP), fmt(s.BlockChance) + "% block")}</div>
  <div class="row section">${["Gear", "Skills", "Passives", "Conditions", "History"].map((t) => button("tab", t, "tab " + (t === tab ? "active" : ""), t)).join("")}<small class="push">${esc(b.label)} · PoB estimate</small></div>`;
  let loadout;
  if (tab === "Gear" || tab === "Skills") {
    loadout = equipment({
      b,
      art,
      icons,
      esc,
      fmt,
      button,
      kv,
      act,
      toast,
      preview,
    });
    html += loadout.html(tab);
  }
  if (tab === "History")
    html += `<section class="panel"><h2>Saved snapshots</h2>${state.versions
      .slice()
      .reverse()
      .map(
        (x) =>
          `<div class="row section">${new Date(x.at).toLocaleString()} <b>${esc(x.label)}</b> ${x.id === current.id ? "Current" : button("restore", "Preview restore", "push", x.id)}</div>`,
      )
      .join("")}</section>`;
  if (tab === "Conditions")
    html += `<section class="panel"><h2>Simulation settings</h2><p>PoB applies conditions only when the build supports them. These values are assumptions.</p>
    <form id="config"><div class="inline">${[
      ["enemyLevel", "Enemy level"],
      ["multiplierRage", "Rage"],
      ["scavengedPlatingStacks", "Scavenged Plating"],
    ]
      .map(([k, l]) =>
        field(
          k,
          l,
          b.config[k] ?? 0,
          "number",
          'min="0" max="' +
            (k === "scavengedPlatingStacks" ? 10 : 100) +
            '" required',
        ),
      )
      .join("")}</div>
    ${check("conditionEnemyArmourBroken", "Enemy armour broken", b.config.conditionEnemyArmourBroken) + check("useEnduranceCharges", "Use Endurance Charges", b.config.useEnduranceCharges)}
    <button class="gold">Preview conditions</button> ${button("charLevel", "Test character level")}</form></section>`;
  if (tab === "Passives")
    html += `<section class="panel"><div class="row section"><input id="find" placeholder="Search passives or #ID" aria-label="Search passive tree">${button("reset", "Fit allocated")}<small>Wheel to zoom · drag to pan · click a node to inspect</small></div>
  <div id="hits" class="row section"></div><canvas class="tree" id="tree"></canvas><div id="nodeInfo"></div></section>`;
  app.innerHTML = html;
  if (loadout) unmount = loadout.mount();
  if ($("#config"))
    $("#config").onsubmit = (e) => {
      e.preventDefault();
      const a = Object.fromEntries(new FormData(e.target));
      preview(
        "lua_set_config",
        {
          enemyLevel: +a.enemyLevel,
          multiplierRage: +a.multiplierRage,
          scavengedPlatingStacks: +a.scavengedPlatingStacks,
          conditionEnemyArmourBroken: !!a.conditionEnemyArmourBroken,
          useEnduranceCharges: !!a.useEnduranceCharges,
        },
        "Combat settings",
      ).catch(() => {});
    };
  if ($("#tree")) drawTree();
}
function drawTree() {
  const canvas = $("#tree"),
    ctx = canvas.getContext("2d"),
    byId = new Map(nodes.map((n) => [n.id, n])),
    allocated = new Set(current.tree.nodes);
  let scale, x, y, drag, selected;
  function fit() {
    const a = nodes.filter((n) => allocated.has(n.id));
    const xs = a.map((n) => n.x),
      ys = a.map((n) => n.y);
    if (!a.length) {
      xs.push(-14000, 14000);
      ys.push(-14000, 14000);
    }
    scale = Math.min(
      canvas.clientWidth / (Math.max(...xs) - Math.min(...xs) + 1200),
      canvas.clientHeight / (Math.max(...ys) - Math.min(...ys) + 1200),
    );
    x =
      canvas.clientWidth / 2 -
      ((Math.max(...xs) + Math.min(...xs)) * scale) / 2;
    y =
      canvas.clientHeight / 2 -
      ((Math.max(...ys) + Math.min(...ys)) * scale) / 2;
    draw();
  }
  function draw() {
    canvas.width = canvas.clientWidth * devicePixelRatio;
    canvas.height = canvas.clientHeight * devicePixelRatio;
    ctx.scale(devicePixelRatio, devicePixelRatio);
    const visible = nodes.filter(
      (n) =>
        Math.abs(n.x * scale + x - canvas.clientWidth / 2) <
          canvas.clientWidth / 2 + 180 &&
        Math.abs(n.y * scale + y - canvas.clientHeight / 2) <
          canvas.clientHeight / 2 + 180,
    );
    for (const n of visible)
      for (const id of n.connections) {
        const m = byId.get(id);
        if (!m || id < n.id) continue;
        ctx.strokeStyle =
          allocated.has(id) && allocated.has(n.id) ? "#eab875" : "#27373b";
        ctx.beginPath();
        ctx.moveTo(n.x * scale + x, n.y * scale + y);
        ctx.lineTo(m.x * scale + x, m.y * scale + y);
        ctx.stroke();
      }
    for (const n of visible) {
      ctx.fillStyle =
        n === selected
          ? "#71f5be"
          : allocated.has(n.id)
            ? "#edbd80"
            : "#51636b";
      ctx.beginPath();
      ctx.arc(
        n.x * scale + x,
        n.y * scale + y,
        n === selected ? 8 : n.type.includes("notable") ? 4 : 2.4,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  }
  function inspect(n, focus) {
    selected = n;
    if (focus) {
      scale = 0.24;
      x = canvas.clientWidth / 2 - n.x * scale;
      y = canvas.clientHeight / 2 - n.y * scale;
    }
    draw();
    $("#nodeInfo").innerHTML =
      `<h3>${esc(n.name)} · #${n.id}</h3><p>${esc(n.stats.join(" · "))}</p>${button("node", allocated.has(n.id) ? "Preview removal" : "Preview allocation", "", n.id)} <small>Sandbox only. Check path and point budget in game.</small>`;
  }
  $("#find").oninput = (e) => {
    const q = e.target.value.trim().toLowerCase();
    const matches = q
      ? nodes
          .filter((n) => n.name.toLowerCase().includes(q) || "#" + n.id === q)
          .slice(0, 10)
      : [];
    $("#hits").innerHTML = matches
      .map((n) => button("focus", n.name + " #" + n.id, "tab", n.id))
      .join("");
    $("#hits").onclick = (e) => {
      if (e.target.dataset.value)
        inspect(byId.get(+e.target.dataset.value), true);
    };
  };
  $("[data-do=reset]").onclick = fit;
  canvas.onwheel = (e) => {
    e.preventDefault();
    const old = scale;
    scale = Math.min(1, Math.max(0.006, scale * Math.exp(-e.deltaY * 0.0015)));
    x = e.offsetX - ((e.offsetX - x) * scale) / old;
    y = e.offsetY - ((e.offsetY - y) * scale) / old;
    draw();
  };
  canvas.onpointerdown = (e) => {
    drag = [e.offsetX, e.offsetY, x, y];
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = (e) => {
    if (drag) {
      x = drag[2] + e.offsetX - drag[0];
      y = drag[3] + e.offsetY - drag[1];
      draw();
    }
  };
  canvas.onpointerup = (e) => {
    if (drag && Math.hypot(e.offsetX - drag[0], e.offsetY - drag[1]) < 5) {
      let distance = 12,
        best;
      for (const n of nodes) {
        const d = Math.hypot(
          n.x * scale + x - e.offsetX,
          n.y * scale + y - e.offsetY,
        );
        if (d < distance) {
          best = n;
          distance = d;
        }
      }
      if (best) inspect(best, false);
    }
    drag = null;
  };
  fit();
}
function tools() {
  const list = ref.catalog.filter(
    (t) =>
      ![
        "lua_ping",
        "lua_load_build",
        "lua_export_build_code",
        "encode_build_code",
        "decode_build_code",
      ].includes(t.name),
  );
  const human = (k) =>
    k
      .replace(/^lua_/, "")
      .replaceAll("_", " ")
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/^./, (s) => s.toUpperCase());
  app.innerHTML =
    heading(
      "Standalone  /  Local calculations",
      "Build tools",
      button("build", "View build"),
    ) +
    `<div class="grid half"><div class="panel"><label>Choose a tool<select id="tool">${list.map((t) => `<option value="${t.name}">${esc(human(t.name))}</option>`).join("")}</select></label><form id="toolsUI"></form></div><section class="panel"><h2>Result</h2><a hidden id="download" href="/guide">Download HTML guide</a><pre id="result">${esc(toolOutput || "Select a tool to begin.")}</pre></section></div>`;
  function configure() {
    const t = list.find((t) => t.name === $("#tool").value),
      s = t.inputSchema,
      inputs = Object.entries(s.properties || {}).filter(
        ([k]) =>
          ![
            "outputDir",
            "outputPath",
            "fetchIcons",
            "iconTimeoutMs",
            "treeVersion",
          ].includes(k),
      );
    $("#toolsUI").innerHTML =
      `<p>${esc(t.description)}</p>` +
      inputs
        .map(([k, v]) => {
          const req = s.required?.includes(k) ? "required" : "";
          const label = human(k) + (req ? " *" : "");
          if (v.type === "boolean")
            return `<label>${esc(label)}<select name="${k}" ${req}><option value="">Default</option><option value="true">Yes</option><option value="false">No</option></select></label>`;
          if (v.enum)
            return `<label>${label}<select name="${k}" ${req}><option value="">Default</option>${options(v.enum)}</select></label>`;
          if (/text|buildCode/i.test(k))
            return `<label>${label}<textarea name="${k}" ${req}></textarea></label>`;
          return field(
            k,
            label +
              (v.type === "array"
                ? " (comma separated)"
                : v.type === "object"
                  ? " (JSON)"
                  : ""),
            "",
            /number|integer/.test(v.type) ? "number" : "text",
            req + ' title="' + esc(v.description) + '"',
          );
        })
        .join("") +
      '<button class="gold">Run tool</button>';
    $("#toolsUI").onsubmit = async (e) => {
      e.preventDefault();
      try {
        const values = new FormData(e.target),
          args = {};
        for (const [k, v] of inputs) {
          const a = values.get(k);
          if (v.type === "boolean") {
            if (a) args[k] = a === "true";
            continue;
          }
          if (!a) continue;
          args[k] =
            v.type === "array"
              ? a
                  .split(",")
                  .map((n) =>
                    ["number", "integer"].includes(v.items?.type)
                      ? Number(n)
                      : n.trim(),
                  )
              : v.type === "object"
                ? JSON.parse(a)
                : /number|integer/.test(v.type)
                  ? Number(a)
                  : a;
        }
        $("#download").hidden = true;
        await preview(t.name, args);
      } catch (e) {
        toast(e.message);
      }
    };
  }
  $("#tool").onchange = configure;
  configure();
}
async function render() {
  unmount?.();
  unmount = undefined;
  location.hash = page;
  document
    .querySelectorAll("nav button")
    .forEach((b) => b.classList.toggle("active", b.dataset.do === page));
  if (page === "maps") return mapping();
  if (page === "ladder") return ladder();
  ref ??= await api("catalog");
  if (page === "tools") return tools();
  ({ current, draft, art, icons } = await api("build"));
  if (tab === "Passives" || draft) nodes ??= await api("tree");
  build();
}
async function act(k, v) {
  if (["maps", "ladder", "build", "tools"].includes(k)) {
    page = k;
    state = await api("state");
    return render();
  }
  if (k === "close") return modal.close();
  if (k === "settings") return settings();
  if (k === "edit") return edit(v);
  if (k === "session" || k === "history") {
    filter = "All";
    return save("range", { from: k === "session" ? Date.now() : 0 });
  }
  if (k === "snapshot") {
    const old = state.ladder.find((s) => s.at === +v);
    return form(
      "Ladder snapshot",
      field(
        "at",
        "Observed at (local time)",
        dt(old?.at ?? Date.now()),
        "datetime-local",
        old ? "step=1 required readonly" : "step=1 required",
      ) +
        field(
          "player",
          "Your cumulative XP (optional)",
          old
            ? (old.player ?? "")
            : (state.rows.findLast((r) => r.after != null)?.after ?? ""),
          "text",
        ) +
        field(
          "cutoff",
          "Rank 1,000 XP or copied row",
          old?.cutoff ?? "",
          "text",
          "required",
        ),
      (a) => save("ladder", { ...a, at: old?.at ?? +new Date(a.at) }),
    );
  }
  if (k === "dropSnap") return save("ladder", { remove: +v });
  if (k === "import") return importBuild();
  if (k === "tab") {
    tab = v;
    return render();
  }
  if (["accept", "discard", "reject"].includes(k)) {
    await save(k, { id: v });
    if (k === "accept") toast("Saved in local history.");
    return;
  }
  if (["restore", "saved", "proposal"].includes(k))
    return preview(k, {}, "", v);
  if (k === "export")
    return form(
      "Export saved snapshot",
      `<label>PoB share code<textarea readonly>${esc(current.code)}</textarea></label>`,
      async () => {
        await navigator.clipboard.writeText(current.code);
        toast("Copied build code");
      },
      "Copy code",
    );
  if (k === "item") {
    const slots = [
      ...new Set([
        ...current.items.map((i) => i.slot),
        ...(v ? [v] : []),
        "Weapon 1",
        "Weapon 2",
        "Helmet",
        "Body Armour",
        "Gloves",
        "Boots",
        "Ring 1",
        "Ring 2",
        "Amulet",
        "Belt",
      ]),
    ];
    return form(
      "Compare an item",
      `<label>Equipment slot<select name="slotName">${options(slots, v)}</select></label><label>Copied item text<textarea required name="text" placeholder="Hover an item in game, press Ctrl+C, then paste here."></textarea></label>`,
      (a) => preview("lua_add_item_text", a, "Replace " + a.slotName),
      "Preview item",
    );
  }
  if (k === "hydrate") {
    if (working) return;
    working = true;
    toast("Loading item rolls and skill data…", true);
    try {
      await api("preview", { name: "inspect_equipment" });
      await render();
      toast("Equipment details ready");
    } finally {
      working = false;
    }
    return;
  }
  if (k === "brief") {
    const main = current.skills.groups.find(
      (g) => g.index === current.skills.mainSocketGroup,
    );
    await navigator.clipboard.writeText(
      "Use dashboard_snapshot and dashboard_load. Review my " +
        current.build_info.ascendClassName +
        " with " +
        (main?.gems.map((v) => v.nameSpec).join(" + ") || "my selected skill") +
        ". Optimize for net mapping XP per hour in SSF. Keep my weapon type and offhand. Check real gear, conditions and clear versus boss tradeoffs. Send your best what-if via dashboard_propose for review.",
    );
    return toast("Review request copied. Paste in your MCP chat.");
  }
  if (k === "noRage")
    return preview("lua_set_config", { multiplierRage: 0 }, "Zero Rage");
  if (k === "fastTest") {
    const [groupIndex, gemIndex] = v.split(",").map(Number);
    return preview(
      "swap_gem",
      {
        groupIndex,
        gemIndex,
        gemName: "Rapid Attacks II",
        level: 1,
        quality: 0,
      },
      "Mapping test · Tectonic Ground → Rapid Attacks II",
    );
  }
  if (k === "charLevel")
    return form(
      "Character level",
      field(
        "level",
        "Level",
        current.build_info.level,
        "number",
        "min=1 max=100 required",
      ),
      (a) => preview("lua_set_level", { level: +a.level }),
      "Preview",
    );
  if (k === "node") {
    const n = nodes.find((n) => n.id === +v),
      remove = current.tree.nodes.includes(+v);
    return preview(
      "lua_update_tree_delta",
      { [remove ? "removeNodes" : "addNodes"]: [+v] },
      (remove ? "Remove " : "Allocate ") + n.name,
    );
  }
  if (k === "main")
    return preview(
      "set_main_selection",
      { mainSocketGroup: +v },
      "Change main skill",
    );
  const [groupIndex, gemIndex] = v.split(",").map(Number);
  if (k === "remove")
    return preview("remove_gem", { groupIndex, gemIndex }, "Remove support");
  if (k === "level" || k === "quality") {
    const gem = current.skills.groups[groupIndex - 1].gems[gemIndex - 1];
    return form(
      gem.nameSpec,
      field(
        k,
        "Gem " + k,
        gem[k],
        "number",
        "required min=" + (k === "level" ? 1 : 0) + " max=40",
      ),
      (a) =>
        preview(
          "lua_set_gem_" + k,
          { groupIndex, gemIndex, [k]: +a[k] },
          gem.nameSpec + " " + k,
        ),
      "Preview",
    );
  }
  if (k === "gem" || k === "swap")
    return form(
      "Test a support",
      field("gemName", "Gem name", "", "text", 'list="gemNames" required') +
        `<datalist id="gemNames">${options(ref.gems)}</datalist>` +
        field("level", "Level", 1, "number", "min=1 max=40 required") +
        field("quality", "Quality", 0, "number", "min=0 max=40 required"),
      (a) =>
        preview(
          k === "swap" ? "swap_gem" : "add_gem",
          { ...a, level: +a.level, quality: +a.quality, groupIndex, gemIndex },
          "Test " + a.gemName,
        ),
      "Preview",
    );
}
document.onclick = (e) => {
  const b = e.target.closest("[data-do]");
  if (b)
    act(b.dataset.do, b.dataset.value || "").catch((e) => toast(e.message));
};
async function refresh() {
  if (modal.open || working) return;
  try {
    const next = await api("state");
    const key = JSON.stringify(next);
    if (last !== key) {
      const first = !state;
      const review =
        state?.proposal?.message !== next.proposal?.message ||
        state?.changed !== next.changed;
      state = next;
      last = key;
      if (
        first ||
        page === "maps" ||
        page === "ladder" ||
        (review && page === "build")
      )
        await render();
    }
  } catch (e) {
    toast("Dashboard: " + e.message);
  }
}
if (["maps", "build", "tools", "ladder"].includes(location.hash.slice(1)))
  page = location.hash.slice(1);
window.onhashchange = () => {
  if (page !== location.hash.slice(1))
    act(location.hash.slice(1) || "maps", "").catch((e) => toast(e.message));
};
await refresh();
setInterval(refresh, 4000);
