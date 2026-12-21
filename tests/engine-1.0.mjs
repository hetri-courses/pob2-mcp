import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { readFileSync } from "node:fs";
import { encodeBuildCode, decodeBuildCode } from "../build/codec.js";
import { parseBuildXml } from "../build/build.js";
import { loadRawTree, nodeCoords } from "../build/treeSvg.js";

import { execFileSync } from "node:child_process";
const xml = readFileSync(
  process.argv[2] || "tests/fixtures/warrior.xml",
  "utf8",
);
const win = process.platform === "win32";
const reference = execFileSync(
  win ? "wsl" : "luajit",
  win
    ? ["--", "luajit", "../../tests/reference.lua"]
    : ["../../tests/reference.lua"],
  { cwd: ".engine/src", input: xml, encoding: "utf8", timeout: 60000 },
);
const expected = JSON.parse(reference.match(/REF (.*)/)[1]);
const buildCode = encodeBuildCode(xml);
const { meta } = parseBuildXml(xml);
const raw = loadRawTree(".engine/src");
assert.equal(nodeCoords(raw, raw.nodes[17745]).x, -5794.84);
const client = new Client({ name: "local-test", version: "1" });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["build/index.js"],
});
const call = async (name, args = {}) => {
  const result = await client.callTool({ name, arguments: args }, undefined, {
    timeout: 120000,
  });
  const text = result.content[0].text;
  assert.ok(!result.isError, name + " " + text.slice(0, 160));
  return JSON.parse(text);
};
try {
  await client.connect(transport);
  console.log((await client.listTools()).tools.length, "tools");
  assert.match(
    JSON.stringify(await call("get_tree_node", { id: 64443 })),
    /Impact Force/,
  );
  assert.match(
    JSON.stringify(await call("search_gems", { query: "Sunder" })),
    /Sunder/,
  );
  await call("lua_load_build", { buildCode });
  const { info } = await call("lua_get_build_info");
  console.log(info);
  assert.equal(info.treeVersion, "1_0");
  assert.equal(info.ascendClassName, meta.ascendClassName);
  const { stats } = await call("lua_get_stats");
  for (const k of ["Life", "Armour", "BlockChance", "TotalDPS"])
    assert.ok(
      Math.abs(stats[k] - expected[k]) < 0.01,
      k + " " + stats[k] + " vs " + expected[k],
    );
  assert.ok(stats.Life > 0 && stats.TotalDPS > 0);
  assert.equal(stats._meta.treeVersion, "1_0");
  assert.equal((await call("lua_get_tree")).tree.treeVersion, "1_0");
  assert.ok((await call("lua_get_items")).items.length);
  assert.match(JSON.stringify(await call("lua_get_skills")), /Sunder/);
  assert.equal(
    (await call("lua_set_config", { multiplierRage: 12 })).config
      .multiplierRage,
    12,
  );
  await call("lua_load_build", { buildCode });
  const result = await call("analyze_item_upgrade", {
    slotName: "Helmet",
    itemText:
      "Rarity: Rare\nSilver Veil\nRusted Greathelm\n--------\n+100 to maximum Life",
  });
  console.log("Upgrade", result.rolledBack, result.deltas.Life);
  assert.ok(result.rolledBack && result.deltas.Life.delta > 0);
  assert.equal((await call("lua_get_stats")).stats.Life, stats.Life);
  assert.equal(
    parseBuildXml(
      decodeBuildCode((await call("lua_export_build_code")).buildCode),
    ).meta.level,
    meta.level,
  );
  console.log("MCP round trip OK");
} finally {
  await client.close();
}
