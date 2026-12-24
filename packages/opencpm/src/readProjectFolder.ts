import { RESERVED_WBS_CODE, type SourceFile } from "@opencpm/lang";
import { nodeModules } from "./node.ts";

const SKIPPED_FOLDERS = new Set<string>([RESERVED_WBS_CODE, ".git"]);

/** Reads every `.cpm` file under a folder, skipping `node_modules` and `.git`, sorted by path, for `parseProject`. Paths are relative to the folder and use `/`. Needs Node: throws `readProjectFolder needs Node` without it, and `<folder> is not a folder` for a missing path or a file. */
export function readProjectFolder(folder: string): SourceFile[] {
  const { fs, path } = nodeModules("readProjectFolder");
  if (!fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`${folder} is not a folder`);
  const files: SourceFile[] = [];
  const visit = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory() && !SKIPPED_FOLDERS.has(entry.name)) visit(full);
      if (entry.isFile() && entry.name.endsWith(".cpm")) {
        files.push({ path: path.relative(folder, full).split(path.sep).join("/"), source: fs.readFileSync(full, "utf8") });
      }
    }
  };
  visit(folder);
  return files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
