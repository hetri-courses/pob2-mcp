import assert from "node:assert/strict";
import test from "node:test";
import { cutoffXP, fetchCutoff, interval } from "../dashboard/ladder.mjs";
import { catchup } from "../dashboard/maps.mjs";

test("accepts cutoff only, including a pasted row, without inventing player XP", () => {
  assert.equal(
    cutoffXP("1,000\tPlayer#1234\tExample\tMaster at Arms\t94\t2,700,000,000"),
    2700000000,
  );
  assert.throws(() => cutoffXP("999 Player Example Titan 95 2,800,000,000"));
  assert.equal(
    catchup(
      [
        { at: 1, cutoff: 5 },
        { at: 10, cutoff: 8, player: null },
      ],
      120,
      4,
    ),
    null,
  );
});
test("only a fresh regular SSF rank 1000 observation can enter from a feed", async () => {
  const url = "https://example.org/ssf";
  const data = {
    realm: "poe2",
    league: "SSF Conquerors of Wraeclast",
    rank: 1000,
    at: Date.now(),
    cutoff: 2700000000,
  };
  const run = (patch = {}, target = url) =>
    fetchCutoff(target, async () => Response.json({ ...data, ...patch }));
  assert.equal(interval, 900000);
  assert.equal((await run()).cutoff, data.cutoff);
  for (const bad of [
    { at: 0 },
    { league: "HC SSF Conquerors of Wraeclast" },
    { rank: 999 },
    { cutoff: 5000000000 },
    { realm: "pc" },
  ])
    await assert.rejects(run(bad));
  await assert.rejects(run({}, "https://pathofexile2.com/ladder"));
});
