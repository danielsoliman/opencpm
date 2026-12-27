import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { importP6Xml } from "../src/read.ts";
import { MESSAGES } from "./messages.ts";

describe("each problem that stops an import, in the spec's words, with its code and its place in the file", () => {
  for (const [problem, { xml, code, place, message }] of Object.entries(MESSAGES)) {
    test(problem, () => assert.deepEqual(importP6Xml(xml), { diagnostics: [{ code, where: { path: place }, message }] }));
  }
});
