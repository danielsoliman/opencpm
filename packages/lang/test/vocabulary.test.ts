import { test } from "node:test";
import assert from "node:assert/strict";
import * as keywords from "../src/schema/keywords.ts";

test("activity types are P6's four, spelled the OpenCPM way", () => {
  assert.deepEqual([...keywords.ACTIVITY_TYPES], ["activity", "milestone start", "milestone finish", "level-of-effort"]);
});

test("constraint kinds are exactly the seven", () => {
  assert.deepEqual(
    [...keywords.CONSTRAINT_KINDS].sort(),
    [
      "as-late-as-possible",
      "finish-on",
      "finish-on-or-after",
      "finish-on-or-before",
      "start-on",
      "start-on-or-after",
      "start-on-or-before",
    ],
  );
});

test("a started activity is given a remaining duration or an expected finish", () => {
  assert.deepEqual([...keywords.PROGRESS_WORDS], ["started", "remaining", "expected-finish", "complete"]);
});

test("no keyword says task", () => {
  const every = Object.values(keywords).flatMap((list) => [...list]);
  assert.ok(every.length > 0);
  assert.deepEqual(
    every.filter((word) => /task/i.test(word)),
    [],
  );
});
