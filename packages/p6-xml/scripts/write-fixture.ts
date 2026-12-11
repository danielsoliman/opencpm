import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { parseProject, writeProject } from "@opencpm/lang";
import { readP6Xml } from "../src/read.ts";

const [number, folder] = process.argv.slice(2);
if (!number || !folder) {
  console.error("Usage: write-fixture <fixture number> <folder>");
  process.exit(1);
}
const name = `p${number.padStart(2, "0")}`;
const { read, diagnostics } = readP6Xml(gunzipSync(readFileSync(new URL(`../fixtures/${name}.xml.gz`, import.meta.url))).toString("utf8"));
if (!read) {
  console.error(`${name} doesn't read: ${diagnostics.map((d) => d.code).join(", ")}`);
  process.exit(1);
}

// pnpm runs package scripts from the package folder; INIT_CWD is the folder the command was typed in.
const target = resolve(process.env.INIT_CWD ?? process.cwd(), folder);
if (existsSync(target) && readdirSync(target).length > 0) {
  console.error(`${target} isn't empty. Delete it first.`);
  process.exit(1);
}
const files = writeProject(read.schedule);
for (const file of files) {
  const path = join(target, file.path);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, file.source);
}
const again = parseProject(files.map((file) => ({ path: file.path, source: readFileSync(join(target, file.path), "utf8") })));
console.log(`Wrote ${name} as ${files.length} .cpm files to ${target}. Reading them back: ${again.diagnostics.length} diagnostics.`);
