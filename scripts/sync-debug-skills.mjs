import { createHash } from "node:crypto";
import { readFileSync, readdirSync, realpathSync, rmdirSync, unlinkSync } from "node:fs";
import { join, resolve } from "node:path";

// Tauri copies changed resources but leaves deleted files in incremental Debug builds.
const root = realpathSync.native(resolve(import.meta.dirname, ".."));
const source = join(root, "bundled", "skills");
const output = join(root, "src-tauri", "target", "debug", "_up_", "bundled", "skills");

function inventory(directory) {
  if (realpathSync.native(directory) !== directory) throw new Error(`Unexpected skills directory: ${directory}`);
  const entries = new Map();
  function scan(relative) {
    for (const item of readdirSync(join(directory, relative), { withFileTypes: true })) {
      const name = join(relative, item.name);
      if (item.isDirectory()) {
        entries.set(name, null);
        scan(name);
      } else if (item.isFile()) {
        entries.set(name, createHash("sha256").update(readFileSync(join(directory, name))).digest("hex"));
      } else {
        throw new Error(`Unsupported skill resource: ${name}`);
      }
    }
  }
  scan("");
  return entries;
}

const expected = inventory(source);
const actual = inventory(output);
if (!expected.size) throw new Error("Missing source skills");
for (const [name, hash] of expected) {
  if (actual.get(name) !== hash) throw new Error(`Missing or mismatched Debug resource: ${name}`);
  actual.delete(name);
}
// Remove only unmatched generated entries, children first. Never recursively delete a tree.
for (const [name, hash] of [...actual].reverse()) {
  const path = join(output, name);
  if (realpathSync.native(path) !== path) throw new Error(`Unexpected Debug path: ${name}`);
  if (hash === null) rmdirSync(path);
  else unlinkSync(path);
}
console.log(`Debug skills verified: ${expected.size} entries; removed ${actual.size} stale entries.`);
