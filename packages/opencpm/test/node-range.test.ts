import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { GUIDE } from "../scripts/bundle.ts";
import { NODE_RANGE_IN_WORDS } from "../scripts/node-range.ts";

test("the guide names the Node range in the words the docs use", () => {
  assert.ok(readFileSync(GUIDE, "utf8").includes(NODE_RANGE_IN_WORDS));
});
