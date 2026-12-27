import { test } from "node:test";
import assert from "node:assert/strict";
import { inTheFile } from "../src/p6FileError.ts";
import * as spellings from "../src/spellings.ts";

const { fromP6, ...byName } = spellings;
const tables: Readonly<Record<string, Readonly<Record<string, string>>>> = byName;

test("every table spells each OpenCPM word once, and its P6 spelling reads back as that word", () => {
  for (const [name, table] of Object.entries(tables)) {
    const entries = Object.entries(table);
    assert.equal(new Set(entries.map(([, spelling]) => spelling)).size, entries.length, name);
    for (const [word, spelling] of entries) assert.equal(fromP6(table, spelling, () => inTheFile(name)), word, `${name}: ${word}`);
  }
});

test("a P6 spelling no table holds is refused with the problem it's given", () => {
  assert.throws(() => fromP6(spellings.RELATIONSHIP_TYPE, "Finish to Middle", () => inTheFile("not a type")), { message: "not a type" });
});
