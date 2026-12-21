import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import path from "node:path";

export const privateDir =
  process.env.POB_LOCAL_DIR ||
  fileURLToPath(new URL("../.local/dashboard", import.meta.url));
export function readState(name: string) {
  try {
    return JSON.parse(
      readFileSync(path.join(privateDir, name + ".json"), "utf8"),
    );
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}
export function saveState(name: string, value: unknown) {
  mkdirSync(privateDir, { recursive: true, mode: 0o700 });
  const dest = path.join(privateDir, name + ".json");
  const temp = dest + "." + randomUUID() + ".tmp";
  writeFileSync(temp, JSON.stringify(value), { mode: 0o600 });
  renameSync(temp, dest);
}
