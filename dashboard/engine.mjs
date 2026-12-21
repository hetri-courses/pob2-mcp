import { runTool, TOOLS, directAction as send } from "../build/core.js";
import { decodeBuildCode, encodeBuildCode } from "../build/codec.js";
import { parseBuildXml } from "../build/build.js";
import { XMLValidator } from "fast-xml-parser";
import { loadTree } from "../build/treeData.js";
import { nodeCoords, loadRawTree } from "../build/treeSvg.js";
import { listGems } from "../build/gemData.js";
import { fetchBuild } from "../build/fetchBuild.js";
import { privateDir } from "../build/workspace.js";
import path from "node:path";
import { randomUUID } from "node:crypto";

const folder = process.env.POB_FORK_PATH;
export const catalog = TOOLS.filter((t) => !t.name.startsWith("dashboard_"));
const mutating = new Set([
  "lua_set_config",
  "lua_set_level",
  "lua_update_tree_delta",
  "lua_add_item_text",
  "lua_set_gem_level",
  "lua_set_gem_quality",
  "synthesize_build",
  "lua_load_build",
]);
const direct = new Set([
  "set_main_selection",
  "add_gem",
  "remove_gem",
  "create_socket_group",
  "remove_skill",
]);
export function tree() {
  const raw = loadRawTree(folder);
  return loadTree(folder).all.flatMap((n) => {
    const pos = nodeCoords(raw, raw.nodes[n.id]);
    return pos ? [{ ...n, x: Math.round(pos.x), y: Math.round(pos.y) }] : [];
  });
}
export function gems() {
  return listGems(folder)
    .map((g) => g.name)
    .sort();
}
async function tool(name, args) {
  if (!catalog.some((t) => t.name === name)) throw Error("Unknown action");
  if (args.treeVersion && !/^\d+_\d+$/.test(args.treeVersion))
    throw Error("Invalid tree version");
  if (name === "generate_build_guide") {
    args = {
      title: args.title,
      outputPath: path.join(privateDir, "guide.html"),
      fetchIcons: false,
    };
  }
  const r = await runTool(name, args);
  if (r.isError) throw Error(r.content[0].text);
  return JSON.parse(r.content[0].text);
}
async function load(code) {
  const xml = decodeBuildCode(code);
  if (
    xml.length > 8e6 ||
    /<!DOCTYPE/i.test(xml) ||
    XMLValidator.validate(xml) !== true
  )
    throw Error("Invalid PoB XML");
  const b = parseBuildXml(xml);
  if (
    !b.raw.PathOfBuilding2?.Build ||
    b.trees[b.activeTree]?.treeVersion !== "1_0"
  )
    throw Error("Choose a PoE 2 export with the active tree converted to 1.0.");
  await send("new_build", {});
  await send("load_build_xml", { xml, name: "Local build" });
  const { info } = await send("get_build_info", {});
  if (
    info.level !== b.meta.level ||
    info.treeVersion !== "1_0" ||
    info.className !== b.meta.className
  )
    throw Error(
      "Engine did not load the selected build. Check the level, class and tree.",
    );
}
async function describe(code, label) {
  const data = { code, label, id: randomUUID(), at: Date.now() };
  for (const key of [
    "stats",
    "tree",
    "items",
    "skills",
    "config",
    "build_info",
  ]) {
    const r = await send("get_" + key, {});
    data[key] = r[key === "build_info" ? "info" : key];
  }
  // Empty Lua tables may arrive as objects.
  if (!Array.isArray(data.items)) data.items = [];
  if (!Array.isArray(data.tree.nodes)) data.tree.nodes = [];
  if (!Array.isArray(data.skills.groups)) data.skills.groups = [];
  for (const group of data.skills.groups)
    if (!Array.isArray(group.gems)) group.gems = [];
  return data;
}
export async function evaluate(current, request) {
  const { name, args = {} } = request;
  if (name === "import") {
    const value = String(args.source).trim();
    const code = value.startsWith("<")
      ? encodeBuildCode(value)
      : (await fetchBuild(value)).buildCode;
    await load(code);
    return {
      draft: await describe(
        code,
        String(args.label || "Imported build").slice(0, 100),
      ),
    };
  }
  if (current) await load(current.code);
  if (name === "inspect_equipment") {
    if (!current) throw Error("Import a build first.");
    return {
      result: {
        items: (await send("get_items", {})).items,
        skills: (await send("get_skills", {})).skills,
      },
    };
  }
  if (name === "swap_gem") {
    await send("remove_gem", args);
    await send("add_gem", args);
  } else if (direct.has(name)) await send(name, args);
  else {
    const result = await tool(name, args);
    if (!mutating.has(name)) return { result };
  }
  const { xml } = await send("export_build_xml", {});
  if (!xml) throw Error("Could not export this change.");
  const code = encodeBuildCode(xml);
  // Re-read exported state so previews match what will survive a restart.
  await load(code);
  return {
    draft: await describe(
      code,
      request.label || name.replace(/^lua_/, "").replaceAll("_", " "),
    ),
  };
}
