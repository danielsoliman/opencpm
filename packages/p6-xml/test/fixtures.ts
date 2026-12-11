import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import type { NotRead } from "../src/fields.ts";
import { readP6Xml, type P6Read } from "../src/read.ts";

const dir = fileURLToPath(new URL("../fixtures/", import.meta.url));

export const FIXTURES = readdirSync(dir)
  .filter((name) => name.endsWith(".xml.gz"))
  .map((name) => name.replace(".xml.gz", ""))
  .sort();

export const fixtureXml = (name: string) => gunzipSync(readFileSync(`${dir}${name}.xml.gz`)).toString("utf8");

export const notReadReport = (name: string): NotRead => JSON.parse(readFileSync(`${dir}${name}.not-read.json`, "utf8"));

export function readFixture(name: string): P6Read {
  const { read, diagnostics } = readP6Xml(fixtureXml(name));
  assert.deepEqual(diagnostics, [], name);
  assert.ok(read, name);
  return read;
}
