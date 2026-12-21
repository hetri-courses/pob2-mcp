import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import {
  StdioClientTransport,
  getDefaultEnvironment,
} from "@modelcontextprotocol/sdk/client/stdio.js";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "waystone-"));
const log = path.join(dir, "Client.txt");
fs.writeFileSync(
  log,
  [1, 6]
    .map(
      (m) =>
        "2026/01/05 12:0" +
        m +
        ':00 4 [DEBUG Client 32] Generating level 70 area "MapTest" with seed ' +
        m +
        "\n",
    )
    .join(""),
);
const env = { POB_LOCAL_DIR: dir, POB_PORT: "0", POE2_LOG: log };
const app = spawn(process.execPath, ["dashboard/server.mjs"], {
  env: { ...process.env, ...env },
  stdio: ["ignore", "pipe", "inherit"],
});
const client = new Client({ name: "dashboard-test", version: "1" });
try {
  const [chunk] = await once(app.stdout, "data", {
    signal: AbortSignal.timeout(15000),
  });
  const url = String(chunk).match(/http:\/\/127.0.0.1:\d+/)[0];
  const post = async (op, data = {}, origin = url) => {
    const res = await fetch(url + "/api/" + op, {
      method: "POST",
      headers: { "content-type": "application/json", origin },
      body: JSON.stringify(data),
    });
    const value = await res.json();
    if (!res.ok) throw Error(value.error);
    return value;
  };
  await assert.rejects(
    post("state", {}, "https://example.com"),
    /Local requests/,
  );
  const { rows } = await post("state");
  assert.equal(rows.length, 2);
  const { totals } = await post("record", {
    key: rows[0].key,
    before: "1,000",
    after: 900,
    spent: 1,
    gained: 0,
    deaths: 1,
  });
  assert.equal(totals.rate, -1200);
  assert.equal(totals.net, -1);
  await post("ladder", { at: 1, player: 900, cutoff: 10000 });
  assert.ok(
    (await post("ladder", { at: 3600001, player: 950, cutoff: 11000 }))
      .projection,
  );
  const source = fs.readFileSync("tests/fixtures/warrior.xml", "utf8");
  await assert.rejects(
    post("preview", {
      name: "import",
      args: { source: source.replace("1_0", "0_5") },
    }),
    /1.0/,
  );
  const { draft } = await post("preview", { name: "import", args: { source } });
  assert.equal((await post("build")).current, undefined);
  await post("accept", { id: draft.id });
  const equipped = await post("build");
  const sunder = equipped.current.skills.groups[0].gems[0];
  assert.ok(sunder.details.damage > 0);
  assert.match(sunder.details.description, /fissure/i);
  assert.ok(equipped.current.items[0].properties.PhysicalDPS > 0);
  if (process.getBuiltinModule("zlib").zstdDecompressSync)
    assert.equal(
      Buffer.from(equipped.icons[sunder.details.icon], "base64").length,
      2048,
    );
  await post("preview", { name: "inspect_equipment" });
  assert.equal((await post("build")).current.id, draft.id);
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["build/index.js"],
      env: { ...getDefaultEnvironment(), ...env },
    }),
  );
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args }, undefined, {
      timeout: 120000,
    });
    if (result.isError) throw Error(result.content[0].text);
    return JSON.parse(result.content[0].text);
  };
  assert.equal((await call("dashboard_snapshot")).totals.rate, -1200);
  await call("dashboard_load");
  await call("lua_set_level", { level: 75 });
  await call("dashboard_propose", { message: "Check level 75" });
  const proposal = await post("preview", { name: "proposal" });
  assert.equal(proposal.draft.build_info.level, 75);
  assert.equal((await post("build")).current.build_info.level, 72);
  await assert.rejects(post("accept", { id: draft.id }), /Preview changed/);
  await post("accept", { id: proposal.draft.id });
  await assert.rejects(
    call("dashboard_propose", { message: "Stale" }),
    /Reload/,
  );
  assert.equal((await post("build")).current.build_info.level, 75);
  const restore = await post("preview", { name: "restore", id: draft.id });
  assert.equal(restore.draft.build_info.level, 72);
  await post("discard");
  assert.equal((await post("state")).versions.length, 2);
  const generated = await post("preview", {
    name: "synthesize_build",
    args: {
      className: "Warrior",
      ascendancyName: "Warbringer",
      level: 72,
      mainSkillName: "Sunder",
      supportCount: 1,
      treePointBudget: 8,
      refineWithCalc: false,
    },
  });
  assert.ok(generated.draft.items.some((i) => i.slot === "Weapon 1"));
  assert.ok(generated.draft.stats.TotalDPS > 0);
  assert.equal((await post("build")).current.build_info.level, 75);
  console.log("Dashboard + independent MCP + approval + history OK");
} finally {
  await client.close();
  if (app.exitCode === null) {
    const done = once(app, "exit");
    app.kill();
    await done;
  }
  fs.rmSync(dir, { recursive: true, force: true });
}
