import { execFileSync } from "node:child_process";
import {
  existsSync,
  readFileSync,
  writeFileSync,
  cpSync,
  readdirSync,
} from "node:fs";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const pin = "fe64d19f40608af7595d4a737441c7651aa33e2f";
const git = (...args) =>
  execFileSync("git", ["-C", ".engine", ...args], { encoding: "utf8" });
if (!existsSync(".engine")) {
  execFileSync(
    "git",
    [
      "clone",
      "--depth",
      "1",
      "--filter=blob:none",
      "--no-checkout",
      "-b",
      "v0.27.0",
      "https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git",
      ".engine",
    ],
    { stdio: "inherit" },
  );
  git(
    "sparse-checkout",
    "set",
    "--no-cone",
    "/src/",
    "/runtime/lua/",
    "!*.png",
    "!*.jpg",
    "!*.dds",
    "!*.webp",
  );
  git("checkout", "--detach", "HEAD");
}
if (git("rev-parse", "HEAD").trim() !== pin)
  throw Error("Unexpected .engine revision. Move it aside first.");

// Stock LuaJIT lacks a few extensions in the desktop runtime. Only translate
// known expressions in the pinned, disposable checkout. Never edit a user's PoB.
for (const dir of ["Classes", "Modules"]) {
  for (const name of readdirSync(".engine/src/" + dir).filter((n) =>
    n.endsWith(".lua"),
  )) {
    const file = ".engine/src/" + dir + "/" + name;
    const old = readFileSync(file, "utf8");
    let s = old
      .replace(/^(\s*)const /gm, "$1local ")
      .replace(
        /^([ \t]*)([\w.[\]]+) (\+|-|\*|\.\.)= (.+)$/gm,
        "$1$2 = $2 $3 ($4)",
      )
      .replace(/(\w+) ([+-])= 1 (?=end|elseif)/g, "$1 = $1 $2 1 ")
      .replace(
        "data.itemBases[baseTypeId]?.name",
        "(data.itemBases[baseTypeId] and data.itemBases[baseTypeId].name)",
      )
      .replace(
        /([\w.[\]]+)\?\.(\[.*?\]\]?|[\w.]+)/g,
        (_, obj, key) =>
          "(" +
          obj +
          " and " +
          obj +
          (key.startsWith("[") ? "" : ".") +
          key +
          ")",
      )
      .replace("or tradeName)?.:lower()", "or tradeName):lower()")
      .replace(
        "|_, key| -> skillCfg.skillCond[key] or cfg.skillCond[key]",
        "function(_,key) return skillCfg.skillCond[key] or cfg.skillCond[key] end",
      );
    // End-of-loop labels have no local variables in scope in LuaJIT.
    if (/^\s*continue\s*$|then continue end/m.test(s)) {
      const lines = s.split("\n");
      lines.forEach((line, i) => {
        if (!/^\s*continue\s*$|then continue end/.test(line)) return;
        const loop = lines
          .slice(0, i)
          .findLast((l) => /^\s*for .* do\s*$/.test(l));
        const end = lines.findIndex(
          (v, j) => j > i && v.trimEnd() === loop.match(/^\s*/)[0] + "end",
        );
        if (end < 0) throw Error("Loop mismatch in " + file);
        lines[i] = line.replace("continue", "goto pobNext" + i);
        lines[end] = "::pobNext" + i + "::\n" + lines[end];
      });
      s = lines.join("\n");
    }
    if (s !== old) writeFileSync(file, s);
  }
}
cpSync("lua-patches/API", ".engine/src/API", { recursive: true });
console.log("PoB v0.27.0 • PoE 2 tree 1.0 ready");
