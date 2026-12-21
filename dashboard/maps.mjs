import fs from "node:fs";
import { StringDecoder } from "node:string_decoder";

export const cap = 4250334444;
export function xpNumber(value) {
  const text = String(value ?? "")
    .trim()
    .replace(/[,\s]/g, "");
  if (!/^\d+$/.test(text) || Number(text) > cap)
    throw Error("Enter cumulative XP from 0 to 4,250,334,444.");
  return Number(text);
}
export function events(lines, character = "") {
  const out = [];
  for (const line of lines) {
    const start = line.match(
      /^(\d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d).*?\[([A-Z]+) Client \d+\] (.*)$/,
    );
    if (!start) continue;
    const at = Date.parse(start[1].replaceAll("/", "-").replace(" ", "T"));
    const message = start[3];
    const area = message.match(
      /^Generating level (\d+) area "([^"]+)" with seed (\d+)/,
    );
    if (area && start[2] === "DEBUG") {
      const [, level, id, seed] = area;
      if (/^Map/.test(id))
        out.push({ kind: "map", at, level: +level, id, seed });
      else if (/^Hideout|_town$/i.test(id)) out.push({ kind: "town", at });
      else if (!/Abyss|Depths/i.test(id)) out.push({ kind: "other", at });
    }
    const notice = message.match(
      /^: (\S+)(?: \([^)]+\))? (?:is now level (\d+)|has been slain\b|has died\b)/i,
    );
    if (
      notice &&
      (!character || notice[1].toLowerCase() === character.toLowerCase())
    )
      out.push({
        kind: notice[2] ? "level" : "death",
        at,
        name: notice[1],
        level: Number(notice[2]) || undefined,
      });
  }
  return out;
}

// A session ends at a campaign transition or extended break. Keep the last
// interval open until the next instance or an explicit ready timestamp.
export function runs(log, edits = {}) {
  const rows = [];
  let row;
  for (const e of log) {
    if (e.kind === "other") {
      row = undefined;
      continue;
    }
    if (e.kind === "map") {
      if (
        row?.seed === e.seed &&
        row.id === e.id &&
        e.at - row.start < 3600000
      ) {
        if (row.returned) row.town += e.at - row.returned;
        row.returned = null;
        continue;
      }
      if (row && e.at - row.start < 3600000) row.end = e.at;
      row = {
        key: e.at + "-" + e.seed,
        start: e.at,
        id: e.id,
        seed: e.seed,
        name:
          e.id === "MapUniqueInitialTower"
            ? "First Tower"
            : e.id.slice(3).replace(/([a-z])([A-Z])/g, "$1 $2"),
        level: e.level,
        town: 0,
        deaths: 0,
        mechanic: "Unmarked",
        spent: 1,
      };
      rows.push(row);
    } else if (row && e.kind === "town") row.returned ??= e.at;
    else if (row && e.kind === "death") row.deaths++;
  }
  return rows.map((r, i) => {
    const edit = edits[r.key] || {};
    const next = rows[i + 1];
    const boundary = r.end && next ? edits[next.key]?.opened || r.end : r.end;
    const end = edit.ready || boundary;
    const before =
      edit.before ??
      (i && rows[i - 1].end === r.start
        ? edits[rows[i - 1].key]?.after
        : undefined);
    const ms = end > r.start ? end - (edit.opened || r.start) : null;
    const town = ms
      ? Math.min(ms, r.town + (r.returned ? Math.max(0, end - r.returned) : 0))
      : null;
    const xp =
      before != null && edit.after != null ? edit.after - before : null;
    return {
      ...r,
      ...edit,
      before,
      end,
      ms,
      town,
      xp,
      rate: ms && xp != null ? (xp * 3600000) / ms : null,
    };
  });
}
export function summary(rows) {
  const valid = rows.filter((r) => r.ms && r.xp != null);
  const tally = (arr, key) => arr.reduce((n, r) => n + r[key], 0);
  const total = tally(valid, "ms");
  const completed = rows.filter((r) => r.ms);
  const stones = rows.filter((r) => r.gained != null);
  return {
    rated: valid.length,
    rate: total ? (tally(valid, "xp") * 3600000) / total : null,
    deaths: tally(rows, "deaths"),
    stoneCount: stones.length,
    net: stones.length
      ? tally(stones, "gained") - tally(stones, "spent")
      : null,
    avg: completed.length ? tally(completed, "ms") / completed.length : null,
  };
}
export function catchup(snaps, rate, hours) {
  const [a, b] = snaps.slice(-2);
  if (
    !b ||
    !Number.isFinite(b.player) ||
    b.at <= a.at ||
    !Number.isFinite(rate)
  )
    return null;
  const growth = ((b.cutoff - a.cutoff) * 3600000) / (b.at - a.at);
  const projected = Math.min(cap, Math.max(0, b.cutoff + growth * hours));
  return {
    growth,
    projected,
    gap: projected - Math.min(cap, Math.max(0, b.player + rate * hours)),
  };
}
export class Tail {
  offset = 0;
  log = [];
  path = "";
  read(file, character) {
    const stat = fs.statSync(file);
    if (
      this.path !== file ||
      this.character !== character ||
      this.inode !== stat.ino ||
      stat.size < this.offset
    ) {
      this.path = file;
      this.character = character;
      this.inode = stat.ino;
      this.offset = Math.max(0, stat.size - 8 * 1024 * 1024);
      this.log = [];
      this.decoder = new StringDecoder("utf8");
      this.partial = "";
    }
    if (stat.size > this.offset) {
      const fd = fs.openSync(file, "r");
      try {
        const data = Buffer.alloc(
          Math.min(stat.size - this.offset, 8 * 1024 * 1024),
        );
        const len = fs.readSync(fd, data, 0, data.length, this.offset);
        this.offset += len;
        const lines = (
          this.partial + this.decoder.write(data.subarray(0, len))
        ).split(/\r?\n/);
        this.partial = lines.pop();
        this.log.push(...events(lines, character));
        this.log = this.log.slice(-3000);
      } finally {
        fs.closeSync(fd);
      }
    }
    return this.log;
  }
}
