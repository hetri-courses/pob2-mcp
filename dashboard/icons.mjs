import fs from "node:fs";
import path from "node:path";
import * as zlib from "node:zlib";

let atlas;
function loadAtlas() {
  const dir = path.join(process.env.POB_FORK_PATH, "Data/Skills");
  const data = fs.readFileSync(path.join(dir, "SkillAssets.lua"), "utf8");
  const lookup = new Map(
    [
      ...data
        .split('["gem-icons_64_64_BC1.dds.zst"]={')[1]
        .matchAll(/\["([^"]+)"\]=(\d+)/g),
    ].map((m) => [m[1], Number(m[2])]),
  );
  const dds = zlib.zstdDecompressSync(
    fs.readFileSync(path.join(dir, "gem-icons_64_64_BC1.dds.zst")),
  );
  if (
    dds.readUInt32LE(128) !== 71 ||
    dds.readUInt32LE(12) !== 64 ||
    dds.readUInt32LE(28) !== 7
  )
    throw Error("Unsupported icon format");
  return { lookup, dds };
}
// PoB packs 64px BC1 textures and six smaller mip levels into a DDS array.
// Return just the first mip of each equipped icon for local canvas drawing.
export function skillIcons(build) {
  if (!build || !zlib.zstdDecompressSync) return {};
  try {
    atlas ??= loadAtlas();
    const icons = {};
    for (const group of build.skills.groups)
      for (const gem of group.gems) {
        const key = gem.details?.icon,
          index = atlas.lookup.get(key);
        if (index) {
          const offset = 148 + (index - 1) * 2744;
          icons[key] = atlas.dds
            .subarray(offset, offset + 2048)
            .toString("base64");
        }
      }
    return icons;
  } catch {
    return {};
  }
}
