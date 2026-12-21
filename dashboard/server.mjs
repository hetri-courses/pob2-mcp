import { cutoffXP, fetchCutoff, interval } from "./ladder.mjs";
import { skillIcons } from "./icons.mjs";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Tail, runs, summary, xpNumber, catchup } from "./maps.mjs";
import { evaluate, catalog, tree, gems } from "./engine.mjs";
import { privateDir, readState, saveState } from "../build/workspace.js";
import { recycleBridge } from "../build/core.js";

const feed = process.env.WAYSTONE_LADDER_FEED;
let ladderMode = feed ? "Checking feed" : "Manual snapshots";
const port = Number(process.env.POB_PORT || 4317);
let host = "127.0.0.1:" + port;
const web = fileURLToPath(new URL("../web/", import.meta.url));
const tail = new Tail();
const defaults = [
  "C:/Program Files (x86)/Steam",
  "D:/Steam",
  "E:/SteamLibrary",
].map((d) => d + "/steamapps/common/Path of Exile 2/logs/Client.txt");
const state = readState("workspace") || {
  versions: [],
  edits: {},
  ladder: [],
  settings: {
    log: process.env.POE2_LOG ?? defaults.find((f) => fs.existsSync(f)) ?? "",
    character: "",
    save: "",
  },
};
const persist = () => saveState("workspace", state);
const current = () => state.versions.at(-1);
const now = () => Date.now();
let draft,
  busy = false,
  lastSnapshot = "";
function view() {
  let status = "Choose Client.txt in Settings",
    log = [];
  if (state.settings.log) {
    try {
      log = tail.read(state.settings.log, state.settings.character);
      status = "Watching Client.txt";
    } catch {
      status = "Client.txt unavailable";
    }
  }
  const all = runs(log, state.edits).slice(-150);
  const recent = all.findLastIndex((row, i) => i > 0 && !all[i - 1].end);
  const rows =
    state.from == null
      ? all.slice(Math.max(0, recent))
      : all.filter((row) => row.start >= state.from);
  const totals = summary(rows);
  const level = log.findLast((e) => e.kind === "level");
  const snapshot = {
    rows,
    totals,
    level,
    ladder: state.ladder,
    build: current() && {
      id: current().id,
      info: current().build_info,
      stats: current().stats,
      skills: current().skills,
      items: current().items,
      tree: current().tree,
    },
  };
  const key = JSON.stringify([
    log.at(-1)?.at,
    rows.length,
    current()?.id,
    state.from,
    status,
  ]);
  if (key !== lastSnapshot) {
    saveState("snapshot", snapshot);
    lastSnapshot = key;
  }
  const proposal = readState("proposal");
  let changed = false;
  try {
    changed =
      !!state.settings.save &&
      fs.statSync(state.settings.save).mtimeMs !== state.lastRead;
  } catch {}
  return {
    ...snapshot,
    build: undefined,
    ladderMode,
    settings: state.settings,
    status,
    busy,
    changed,
    versions: state.versions.map(({ id, at, label, build_info }) => ({
      id,
      at,
      label,
      build_info,
    })),
    proposal: proposal
      ? { message: proposal.message, stale: proposal.base !== current()?.id }
      : null,
    from: state.from,
    rolling: summary(rows.slice(-5)),
    projection: catchup(state.ladder, totals.rate, 4),
  };
}
function int(n, max = 100000) {
  if (!Number.isSafeInteger(n) || n < 0 || n > max)
    throw Error("Check the numeric values.");
  return n;
}
async function api(op, data) {
  if (op === "state") return view();
  if (op === "build") {
    const b = current(),
      extra = readState("details");
    const equipped =
      b && extra?.id === b.id
        ? { ...b, items: extra.items, skills: extra.skills }
        : b;
    return {
      current: equipped,
      draft,
      art: readState("art"),
      icons: skillIcons(equipped),
    };
  }
  if (op === "catalog") return { catalog, gems: gems() };
  if (op === "tree") return tree();
  if (busy && ["discard", "accept", "reject"].includes(op))
    throw Error("Wait for the running preview.");
  if (op === "settings") {
    const { save, log, character } = data;
    if (log && (!/Client\.txt$/i.test(log) || !fs.statSync(log).isFile()))
      throw Error("Choose the full path to Client.txt");
    if (save && (!/\.xml$/i.test(save) || !fs.statSync(save).isFile()))
      throw Error("Choose a saved PoB XML file");
    state.settings = { log, save, character };
  } else if (op === "range") {
    state.from = int(data.from, now() + 5000);
  } else if (op === "record") {
    const row = view().rows.find((r) => r.key === data.key);
    if (!row) throw Error("Map unavailable. Refresh your list.");
    const edit = {
      mechanic: String(data.mechanic || "Unmarked").slice(0, 45),
      notes: String(data.notes || "").slice(0, 200),
      deaths: int(data.deaths),
      spent: int(data.spent),
    };
    for (const k of ["before", "after"])
      if (data[k] != null && data[k] !== "") edit[k] = xpNumber(data[k]);
    if (data.gained != null && data.gained !== "")
      edit.gained = int(data.gained);
    if (data.opened) {
      edit.opened = int(data.opened, row.start);
      const prev = view().rows.findLast((r) => r.start < row.start);
      if (
        prev &&
        (prev.ready || prev.start) >= edit.opened &&
        prev.ready !== edit.opened
      )
        throw Error("Opening overlaps the previous map.");
      if (row.start - edit.opened > 3600000)
        throw Error("Opening must be within one hour before entry.");
    }
    if (data.ready) {
      edit.ready = int(data.ready, now() + 1000);
      const next = view().rows.find((r) => r.start > row.start);
      if (next && edit.ready > (next.opened || next.start))
        throw Error("Ready time overlaps the next map.");
      if (edit.ready <= row.start)
        throw Error("Ready time must follow map entry");
    }
    state.edits[row.key] = edit;
  } else if (op === "ladder") {
    if (data.remove)
      state.ladder = state.ladder.filter((s) => s.at !== data.remove);
    else {
      const snap = {
        at: int(data.at, now() + 1000),
        player:
          data.player == null || data.player === ""
            ? null
            : xpNumber(data.player),
        cutoff: cutoffXP(data.cutoff),
      };
      state.ladder = [
        ...state.ladder.filter((s) => s.at !== snap.at),
        snap,
      ].sort((a, b) => a.at - b.at);
    }
  } else if (op === "reject") {
    saveState("proposal", null);
    if (draft?.proposed) draft = null;
  } else if (op === "discard") draft = null;
  else if (op === "accept") {
    if (!draft || draft.id !== data.id || draft.parent !== current()?.id)
      throw Error("Preview changed. Review again.");
    if (draft.proposed) {
      if (readState("proposal")?.code !== draft.code)
        throw Error("Proposal changed. Review again.");
      saveState("proposal", null);
    }
    if (draft.fileTime) state.lastRead = draft.fileTime;
    state.versions.push(draft);
    state.versions = state.versions.slice(-20);
    draft = null;
  } else if (op === "preview") {
    if (busy) throw Error("A calculation is already running.");
    busy = true;
    try {
      let request = data,
        fileTime;
      if (data.name === "proposal") {
        const proposal = readState("proposal");
        if (!proposal || proposal.base !== current()?.id)
          throw Error("Proposal is out of date.");
        request = {
          name: "import",
          args: { label: proposal.message, source: proposal.code },
        };
      } else if (data.name === "saved") {
        const file = state.settings.save;
        fileTime = fs.statSync(file).mtimeMs;
        request = {
          name: "import",
          args: {
            label: path.basename(file),
            source: fs.readFileSync(file, "utf8"),
          },
        };
      } else if (data.name === "restore") {
        const old = state.versions.find((v) => v.id === data.id);
        if (!old) throw Error("Snapshot unavailable");
        request = {
          name: "import",
          args: { label: "Restore " + old.label, source: old.code },
        };
      }
      const result = await evaluate(current(), request);
      if (data.name === "inspect_equipment")
        saveState("details", { id: current().id, ...result.result });
      if (result.draft)
        draft = {
          ...result.draft,
          parent: current()?.id,
          proposed: data.name === "proposal",
          fileTime,
        };
      return result;
    } finally {
      busy = false;
    }
  } else throw Error("Unknown operation");
  persist();
  lastSnapshot = "";
  return view();
}
const files = {
  "/": "index.html",
  "/app.js": "app.js",
  "/equipment.js": "equipment.js",
  "/equipment.css": "equipment.css",
  "/compass.png": "compass.png",
  "/relics.png": "relics.png",
  "/inventory.png": "inventory.png",
  "/skills.png": "skills.png",
  "/style.css": "style.css",
  "/guide": "guide.html",
};
const server = http.createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
  );
  res.setHeader("X-Content-Type-Options", "nosniff");
  try {
    if (
      req.headers.host !== host ||
      (req.headers.origin && req.headers.origin !== "http://" + host)
    )
      throw Error("Local requests only");
    if (req.method === "GET" && Object.hasOwn(files, req.url)) {
      if (req.url.endsWith(".png")) {
        const local = ["/inventory.png", "/skills.png"].includes(req.url);
        res.setHeader("Content-Type", "image/png");
        res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
        return res.end(
          fs.readFileSync(path.join(local ? privateDir : web, files[req.url])),
        );
      }
      if (req.url === "/guide")
        res.setHeader("Content-Disposition", "attachment; filename=guide.html");
      res.setHeader(
        "Content-Type",
        { js: "text/javascript", html: "text/html", css: "text/css" }[
          files[req.url].split(".").pop()
        ] + "; charset=utf-8",
      );
      return res.end(
        fs.readFileSync(
          path.join(req.url === "/guide" ? privateDir : web, files[req.url]),
        ),
      );
    }
    if (
      req.method !== "POST" ||
      req.headers["content-type"] !== "application/json" ||
      !req.url.startsWith("/api/")
    )
      throw Error("Invalid request");
    let body = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 9e6) throw Error("Import is too large");
    }
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(await api(req.url.slice(5), JSON.parse(body))));
  } catch (e) {
    res.statusCode = 400;
    res.end(JSON.stringify({ error: e.message }));
  }
});
server.listen(port, "127.0.0.1", () => {
  host = "127.0.0.1:" + server.address().port;
  if (feed) {
    const poll = async () => {
      try {
        const snap = await fetchCutoff(feed);
        if (snap.at > (state.ladder.at(-1)?.at ?? 0)) {
          state.ladder.push(snap);
          persist();
          lastSnapshot = "";
        }
        ladderMode = "Feed connected · 15 min checks";
      } catch {
        ladderMode = "Feed unavailable · retry in 15 min";
      }
    };
    void poll();
    setInterval(poll, interval).unref();
  }
  console.log("Dashboard ready at http://" + host);
});
setInterval(() => {
  try {
    view();
  } catch (e) {
    console.error(e.message);
  }
}, 4000).unref();
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, async () => {
    server.close();
    await recycleBridge("exit");
    process.exit();
  });
