// Screen-space slot rectangles, normalized against an optional local inventory skin.
const slots = [
  ["Weapon 1", 99, 162, 148, 286, 4, "Main hand"],
  ["Weapon 2", 649, 162, 148, 286, 5, "Off hand"],
  ["Helmet", 374, 142, 149, 149, 6],
  ["Body Armour", 374, 299, 149, 220, 7],
  ["Amulet", 547, 283, 79, 78, 9],
  ["Ring 1", 271, 370, 79, 78, 8],
  ["Ring 2", 547, 370, 79, 78, 8],
  ["Belt", 374, 527, 149, 78, 11],
  ["Gloves", 201, 456, 149, 149, 14],
  ["Boots", 547, 456, 149, 149, 10],
  ["Flask 1", 236, 615, 78, 145, 12],
  ["Flask 2", 582, 615, 78, 145, 13],
  ["Charm 1", 340, 650, 72, 73, 15],
  ["Charm 2", 412, 650, 72, 73, 15],
  ["Charm 3", 484, 650, 72, 73, 15],
];
const sprite = (i) =>
  `<span class="relic" style="background-position:${((i % 4) * 100) / 3}% ${(Math.floor(i / 4) * 100) / 3}%"></span>`;
const gemSprites = {
  "Brutality II": [282, 945],
  "Fist of War II": [390, 945],
  "Tectonic Ground": [496, 945],
  "Aftershock II": [602, 945],
  "Rage III": [390, 346],
  "Rapid Attacks II": [496, 346],
  Heft: [602, 346],
};

function drawIcon(canvas, encoded) {
  const bytes = Uint8Array.from(atob(encoded), (x) => x.charCodeAt(0));
  const view = new DataView(bytes.buffer),
    ctx = canvas.getContext("2d");
  const img = ctx.createImageData(64, 64);
  const rgb = (n) => [
    ((n >> 11) * 255) / 31,
    (((n >> 5) & 63) * 255) / 63,
    ((n & 31) * 255) / 31,
  ];
  for (let i = 0; i < 256; i++) {
    const a = view.getUint16(i * 8, true),
      b = view.getUint16(i * 8 + 2, true),
      mask = view.getUint32(i * 8 + 4, true);
    const c = rgb(a),
      d = rgb(b),
      mix = (t) => c.map((v, j) => v * t + d[j] * (1 - t));
    const colors = [c, d, mix(a > b ? 2 / 3 : 0.5), mix(1 / 3)];
    for (let j = 0; j < 16; j++) {
      const k = (mask >>> (j * 2)) & 3;
      if (k === 3 && a <= b) continue;
      const offset =
        4 *
        ((Math.floor(i / 16) * 4 + Math.floor(j / 4)) * 64 +
          (i % 16) * 4 +
          (j % 4));
      img.data.set([...colors[k], 255], offset);
    }
  }
  ctx.putImageData(img, 0, 0);
}

export function equipment({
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
}) {
  const main = b.skills.groups.find(
      (g) => g.index === b.skills.mainSocketGroup,
    ),
    skill = main?.gems[0];
  const registry = new Map();
  const add = (key, entry) => {
    registry.set(key, entry);
    return `data-inspect="${esc(key)}" aria-label="${esc(entry.label)}"`;
  };
  const name = (g) => g.nameSpec || "Unnamed gem";
  const property = (l, v) =>
    v != null && v !== "" ? `<div><span>${esc(l)}</span> ${esc(v)}</div>` : "";
  function itemCard(item, advanced) {
    const p = item.properties || {},
      raw = item.raw || "",
      lines = raw.split("\n");
    const attrs = lines.filter((x) =>
      /^(Quality|LevelReq|Item Level|Rune|Sockets|Armour|Evasion|Energy Shield):/.test(
        x,
      ),
    );
    const mods = Array.isArray(item.mods)
      ? item.mods
      : lines
          .slice(lines.findIndex((x) => x.startsWith("Implicits:")) + 1)
          .map((line) => ({ line: line.replace(/\{[^}]*\}/g, "") }));
    return `<div class="tipTitle ${esc(item.rarity)}">${esc(item.name.split(", ")[0])}${item.baseName && !item.name.startsWith(item.baseName) ? "<br>" + esc(item.baseName) : ""}</div><div class="tipBody">
  <small>${esc(item.type)} · ${esc(item.slot)}</small>
  ${p.PhysicalMax ? property("Physical damage", p.PhysicalMin + "–" + p.PhysicalMax) + property("Critical hit chance", p.CritChance + "%") + property("Attacks per second", fmt(p.AttackRate)) + property("Physical DPS", fmt(p.PhysicalDPS)) : ""}
  ${["Armour", "Evasion", "EnergyShield", "BlockChance"]
    .filter((k) => p[k])
    .map((k) =>
      property(
        k === "BlockChance" ? "Block chance" : k,
        fmt(p[k]) + (k === "BlockChance" ? "%" : ""),
      ),
    )
    .join("")}
  ${attrs
    .filter((x) => advanced || /^(Quality|LevelReq|Rune):/.test(x))
    .map((x) => {
      let [a, c] = x.split(": ");
      return property(
        a === "LevelReq" ? "Requires level" : a,
        c + (a === "Quality" ? "%" : ""),
      );
    })
    .join("")}
  <hr>${mods
    .filter((m) => advanced || !m.line.startsWith("Bonded:"))
    .map(
      (m) =>
        `<div class="${m.fractured ? "fracture" : "modifier"}">${esc(m.line)}${advanced && m.range && m.range !== m.line ? ` <small>${esc(m.range.match(/\([^)]+\)/g)?.join(" "))}</small>` : ""}</div>`,
    )
    .join("")}
  ${
    advanced
      ? "<hr>" +
        lines
          .filter((x) => /^(Prefix|Suffix):/.test(x))
          .map((x) => `<small>${esc(x.replace(/\{[^}]*\}/g, ""))}</small>`)
          .join("<br>")
      : ""
  }</div>`;
  }
  function gemCard(gem, advanced) {
    const d = gem.details || {};
    return `<div class="tipTitle gemTitle">${esc(name(gem))}</div><div class="tipBody"><small>${gem.isSupport ? "Support" : "Skill"} · ${esc(d.tags)}</small>
  ${property("Level", gem.level)}${property("Quality", gem.quality + "%")}
  ${d.mana ? property("Base cost", d.mana + " Mana") : ""}${d.costIncrease ? property("Mana multiplier", 100 + d.costIncrease + "%") : ""}
  ${d.attackTime ? property("Added attack time", "+" + d.attackTime + "s") : ""}${d.damage ? property("Attack damage", fmt(100 * d.damage) + "%") : ""}
  ${d.required ? property("Requires level", d.required) : ""}${property("Weapon", d.weapon)}
  ${d.description ? `<hr><em>${esc(d.description)}</em>` : ""}
  ${advanced ? "<hr>" + property("Effect", gem.skillId) + property("Enabled", gem.enabled ? "Yes" : "No") + property("Source", "PoB 2 · 1.0") : ""}</div>`;
  }
  function inventory() {
    const rendered = new Set();
    const parts = slots
      .map(([slot, x, y, w, h, tile, label]) => {
        const item = b.items.find((i) => i.slot === slot);
        const matches = item && art?.items?.[slot] === item.name;
        rendered.add(slot);
        const style = `left:${(x / 887) * 100}%;top:${((y - 130) / 645) * 100}%;width:${(w / 887) * 100}%;height:${(h / 645) * 100}%`;
        if (!item)
          return `<button type="button" class="equip empty" style="${style}" data-do="item" data-value="${slot}" aria-label="Compare ${slot}"><span>${slot}</span></button>`;
        const meta = add(slot, {
          label: slot + " · " + item.name,
          card: (a) => itemCard(item, a),
          item,
          quick: ["item", slot],
        });
        return `<button type="button" class="equip ${matches ? "skinned" : ""}" style="${style}" ${meta}>${matches ? "" : sprite(tile) + `<span class="equipLabel">${label || slot}</span>`}</button>`;
      })
      .join("");
    const extra = b.items
      .filter((i) => !rendered.has(i.slot))
      .map(
        (i) =>
          `<button ${add(i.slot, { label: i.name, item: i, card: (a) => itemCard(i, a), quick: ["item", i.slot] })}>${esc(i.slot)} · ${esc(i.name)}</button>`,
      )
      .join("");
    return `<div class="armory"><div class="engraved">Inventory</div><div class="paper ${art ? "skin" : ""}">${parts}</div>${extra}<div class="hint">Hover to inspect &nbsp; · &nbsp; Alt for rolls &nbsp; · &nbsp; Ctrl + click to compare &nbsp; · &nbsp; Right-click for actions</div></div>`;
  }
  function skills() {
    return `<div class="armory"><div class="engraved">Skills</div><div class="links">${b.skills.groups
      .filter((g) => g.gems[0]?.nameSpec)
      .sort((a, b) => Number(b === main) - Number(a === main))
      .map((g) => {
        const active = g.gems[0],
          selected = main === g;
        const gems = g.gems.map((v, j) => {
          const key = g.index + "," + v.index;
          const meta = add(key, {
            label: name(v),
            gem: v,
            group: g,
            key,
            card: (a) => gemCard(v, a),
            quick: [v.isSupport ? "swap" : "level", key],
          });
          const pos = art && gemSprites[v.nameSpec];
          const icon = icons?.[v.details?.icon]
            ? `<canvas data-icon="${esc(v.details.icon)}" width="64" height="64"></canvas>`
            : pos
              ? `<span class="cut" style="background-position:${((pos[0] - 27) / (864 - 54)) * 100}% ${((pos[1] - 27) / (1141 - 54)) * 100}%"></span>`
              : sprite((v.details?.colour || 4) - 1);
          return `<button type="button" class="socket ${j ? "support" : "activeGem"} ${v.enabled ? "" : "off"}" ${meta}>${icon}</button>`;
        });
        return `<article class="linkRow ${selected ? "chosen" : ""}"><div class="skillHead">${gems[0]}<div><strong>${esc(name(active))}</strong><small>Lv. ${active.level} · ${active.quality}% quality${g.enabled === false ? " · Disabled" : ""}</small></div>${selected ? `<span class="accent">Main skill<br>${fmt(b.stats.AverageDamage)} avg.</span>` : button("main", "Set main", "link", g.index)}</div>
    <div class="supportRail">${gems.slice(1).join("")}${button("gem", "+", "addSocket", g.index)}</div></article>`;
      })
      .join(
        "",
      )}</div><div class="hint">Select a gem for actions · Alt for details · Ctrl + click to change a gem</div></div>`;
  }
  function companion() {
    const s = b.stats,
      c = b.config,
      move = b.items
        .find((i) => i.slot === "Boots")
        ?.mods?.find?.((m) => m.line.includes("Movement Speed"));
    const sunder = skill?.nameSpec === "Sunder",
      ground = main?.gems.find((g) => g.nameSpec === "Tectonic Ground");
    const totem = b.skills.groups.some(
      (g) => g.gems[0]?.nameSpec === "Shockwave Totem" && g.enabled !== false,
    );
    const compare = button("item", "Compare gear", "", "Weapon 1");
    return `<aside><section class="coach panel"><div class="row"><img src="/compass.png" alt=""><div><div class="label accent">Build companion</div><h2>${esc(skill?.nameSpec || "Loadout")}</h2></div></div>
  <p>${sunder && ground && totem ? "Tectonic Ground feeds Shockwave Totem. Test a faster swing for mapping and keep a separate boss setup for eruptions. The main skill estimate alone misses this interaction." : "Preview changes against the saved build. Check time per attack, mana cost and defences alongside damage."}</p>
  <div class="row">${b.items.length && !b.items[0].properties ? button("hydrate", "Load item details") : ""}${sunder && ground ? button("fastTest", "Test Rapid Attacks II", "gold", main.index + "," + ground.index) : compare}${skill && !skill.isSupport ? button("level", "Test level", "", main.index + "," + skill.index) : ""}</div>
  <hr><div class="label">PoB assumptions</div>
  ${kv("Enemy level", c.enemyLevel ?? "Default") + kv("Rage", c.multiplierRage ?? "Default") + kv("Endurance charges", c.useEnduranceCharges ? "Enabled" : "Default / off") + kv("Enemy armour broken", c.conditionEnemyArmourBroken ? "Yes" : "Default / off")}
  <div class="row section">${c.multiplierRage ? button("noRage", "Test zero Rage") : ""}${button("tab", "Conditions", "link", "Conditions")}</div>
  <details><summary>Ask your assistant</summary><p>In a connected MCP chat, ask for a build review. The assistant can read the latest snapshot and propose changes here. These quick tests run locally.</p>${button("brief", "Copy review request")}</details>
  </section><section class="panel"><h2>Character sheet</h2>${move ? kv("Boots", move.line) : ""}${[
    "Life",
    "Armour",
    "BlockChance",
    "FireResist",
    "ColdResist",
    "LightningResist",
    "ChaosResist",
    "Mana",
    "ManaCost",
    "ManaRegen",
    "SpiritUnreserved",
    "HitChance",
    "Speed",
    "CritChance",
    "PhysicalMaximumHitTaken",
    "FireMaximumHitTaken",
    "ColdMaximumHitTaken",
    "LightningMaximumHitTaken",
    "ChaosMaximumHitTaken",
    "EnergyShield",
    "MovementSpeedMod",
  ]
    .filter((k) => s[k] != null)
    .map((k) =>
      kv(
        k === "Speed"
          ? "Actions per second"
          : k.replace(/([a-z])([A-Z])/g, "$1 $2"),
        fmt(s[k]) + (/Resist|Chance/.test(k) ? "%" : ""),
      ),
    )
    .join("")}</section></aside>`;
  }
  function mount() {
    const tip = document.createElement("div");
    tip.className = "detailTip";
    tip.hidden = true;
    tip.setAttribute("role", "tooltip");
    const dialog = document.createElement("dialog");
    dialog.className = "pinned";
    document.body.append(tip, dialog);
    const abort = new AbortController(),
      on = (type, fn) =>
        document.addEventListener(type, fn, { signal: abort.signal });
    let target,
      advanced = false;
    const lookup = (t) => registry.get(t.dataset.inspect);
    function show(t, alt) {
      if (dialog.open || document.querySelector("#modal[open]")) return;
      target = t;
      advanced = alt;
      tip.innerHTML =
        lookup(t).card(alt) +
        '<div class="hint">Click to pin · Right-click for actions</div>';
      tip.hidden = false;
      const r = t.getBoundingClientRect(),
        w = tip.offsetWidth,
        h = tip.offsetHeight;
      tip.style.left =
        Math.max(
          6,
          Math.min(
            innerWidth - w - 6,
            r.right + w + 16 < innerWidth ? r.right + 9 : r.left - w - 9,
          ),
        ) + "px";
      tip.style.top =
        Math.max(6, Math.min(innerHeight - h - 6, r.top - 20)) + "px";
    }
    function hide() {
      target = null;
      tip.hidden = true;
    }
    function pin(t) {
      hide();
      const d = lookup(t);
      const actions = d.item
        ? button("item", "Compare replacement", "gold", d.item.slot) +
          button("copyItem", "Copy PoB text")
        : button("level", "Level", "", d.key) +
          button("quality", "Quality", "", d.key) +
          (d.gem.isSupport
            ? button("swap", "Replace", "gold", d.key) +
              button("remove", "Remove", "", d.key)
            : button("gem", "Add support", "gold", d.group.index) +
              button("main", "Set main", "", d.group.index));
      dialog.innerHTML = `<div class="row right">${button("unpin", "Close")}</div>${d.card(true)}<div class="row section">${actions}</div>${d.item ? `<details><summary>PoB item text</summary><pre>${esc(d.item.raw)}</pre></details>` : ""}`;
      dialog.onclick = (e) => {
        const el = e.target.closest("button");
        if (!el) return;
        e.stopPropagation();
        dialog.close();
        if (el.dataset.do === "copyItem")
          navigator.clipboard.writeText(d.item.raw).then(
            () => toast("Copied PoB text"),
            () => toast("Clipboard unavailable"),
          );
        else if (el.dataset.do !== "unpin")
          act(el.dataset.do, el.dataset.value).catch((e) => toast(e.message));
      };
      dialog.showModal();
    }
    for (const t of document.querySelectorAll("[data-inspect]")) {
      t.onpointerenter = (e) => {
        if (e.pointerType !== "touch") show(t, e.altKey);
      };
      t.onpointerleave = hide;
      t.onfocus = () => show(t, false);
      t.onblur = hide;
      t.oncontextmenu = (e) => {
        e.preventDefault();
        pin(t);
      };
      t.onclick = (e) => {
        hide();
        if (e.ctrlKey || e.metaKey)
          act(...lookup(t).quick).catch((err) => toast(err.message));
        else pin(t);
      };
    }
    for (const c of document.querySelectorAll("[data-icon]"))
      drawIcon(c, icons[c.dataset.icon]);
    on("keydown", (e) => {
      if (e.key === "Escape") hide();
      if (target && e.key === "Alt") {
        e.preventDefault();
        if (!advanced) show(target, true);
      }
    });
    on("keyup", (e) => {
      if (target && e.key === "Alt") show(target, false);
    });
    on("scroll", hide);
    window.addEventListener("resize", hide, { signal: abort.signal });
    window.addEventListener("blur", hide, { signal: abort.signal });
    return () => {
      abort.abort();
      tip.remove();
      dialog.remove();
    };
  }
  return {
    html: (t) =>
      `<div class="grid loadout">${t === "Gear" ? inventory() : skills()}${companion()}</div>`,
    mount,
  };
}
