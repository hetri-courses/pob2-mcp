import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  cap,
  events,
  runs,
  summary,
  catchup,
  Tail,
  xpNumber,
} from "../dashboard/maps.mjs";
const line = (minute, msg) =>
  "2026/11/18 13:" +
  String(minute).padStart(2, "0") +
  ":00 412 [DEBUG Client 42] " +
  msg;
const map = (minute, seed = 1, id = "MapTower") =>
  line(minute, 'Generating level 72 area "' + id + '" with seed ' + seed);
const log = events(
  [
    map(0),
    line(1, ": Someone has been slain."),
    line(2, ": Test has been slain."),
    map(3, 8, "HideoutForest"),
    map(4),
    map(7, 9, "HideoutForest"),
    map(10, 2),
    map(15, 3),
  ],
  "Test",
);
test("counts re-entry once and includes both hideout stops", () => {
  const rows = runs(log);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].deaths, 1);
  assert.equal(rows[0].town, 240000);
  assert.equal(rows[0].ms, 600000);
  assert.equal(rows[0].level, 72);
  assert.equal(summary(rows).rate, null);
});
test("time weights net gains and preserves losses, zero returns and missing observations", () => {
  const [a, b] = runs(log);
  const rows = runs(log, {
    [a.key]: { before: 300, after: 200, gained: 0 },
    [b.key]: { after: 500, gained: 3 },
  });
  assert.equal(rows[0].rate, -600);
  assert.equal(rows[1].before, 200);
  assert.equal(summary(rows).net, 1);
  assert.equal(summary(rows).rate, 800);
  assert.equal(summary(rows).rated, 2);
});
test("manual bounds and breaks", () => {
  const [a, b] = runs(log);
  const edited = runs(log, {
    [a.key]: { opened: a.start - 10000 },
    [b.key]: { opened: b.start - 30000, ready: b.start + 9000 },
  });
  assert.equal(edited[0].ms, 580000);
  assert.equal(edited[1].ms, 39000);
  assert.equal(
    runs([...log, { ...log[0], at: b.start + 7200000 }])[2].ms,
    null,
  );
  assert.equal(
    runs(events([map(0), map(1, 2, "G1_1"), map(5, 4)]))[0].ms,
    null,
  );
});
test("ladder needs two dates, caps both players and handles negative pace", () => {
  const snaps = [
    { at: 1, cutoff: cap - 200, player: cap - 300 },
    { at: 3600001, cutoff: cap - 100, player: cap - 200 },
  ];
  assert.equal(catchup(snaps.slice(1), 10, 4), null);
  assert.equal(catchup(snaps, null, 4), null);
  assert.equal(catchup(snaps, 100, 4).gap, 0);
  assert.equal(catchup(snaps, -100, 4).gap, 600);
  assert.equal(xpNumber("4,250,334,444"), cap);
  for (const invalid of ["", cap + 1, -10, "1e3"])
    assert.throws(() => xpNumber(invalid));
});
test("log append, partial lines, character switch and rotation", (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "waystone-"));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const file = path.join(folder, "Client.txt"),
    tail = new Tail();
  fs.writeFileSync(file, map(0) + "\n" + line(1, ": Test is now level 73."));
  assert.equal(tail.read(file, "Test").length, 1);
  fs.appendFileSync(file, "\n");
  assert.equal(tail.read(file, "Test")[1].level, 73);
  assert.equal(tail.read(file, "Other").length, 1);
  fs.writeFileSync(file, map(2, 3) + "\n");
  assert.equal(tail.read(file, "Other")[0].seed, "3");
});
