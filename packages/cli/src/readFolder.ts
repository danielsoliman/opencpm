import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type { SourceFile } from "@batten/lang";

const SKIPPED_FOLDERS = new Set(["node_modules", ".git"]);

export function readFolder(folder: string): SourceFile[] {
  const files: SourceFile[] = [];
  const visit = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory() && !SKIPPED_FOLDERS.has(entry.name)) visit(full);
      if (entry.isFile() && entry.name.endsWith(".batten")) {
        files.push({ path: relative(folder, full).split(sep).join("/"), source: readFileSync(full, "utf8") });
      }
    }
  };
  visit(folder);
  return files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
