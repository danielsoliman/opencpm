import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { isKept } from "../src/fields.ts";
import { committedReports, limitationsMarkdown, LIMITATIONS_FILE } from "../src/limitations.ts";
import { NOT_READ_GROUPS } from "../src/notReadIssues.ts";

describe("AC 73: LIMITATIONS.md", () => {
  test("matches what the C09 rows and the not-read reports generate", () => {
    assert.equal(readFileSync(LIMITATIONS_FILE, "utf8"), limitationsMarkdown(committedReports()), "run pnpm --filter @opencpm/p6-xml limitations");
  });

  test("a not-read element with no CPM issue stops the generator, naming it", () => {
    assert.throws(() => limitationsMarkdown([{ "Project/Activity/Feedback": 3 }]), /Project\/Activity\/Feedback/);
  });

  test("each element has one issue, and none is an element the reader reads", () => {
    const elements = NOT_READ_GROUPS.flatMap((group) => group.elements);
    assert.deepEqual(elements.filter((element, i) => elements.indexOf(element) !== i), []);
    assert.deepEqual(elements.filter(isKept), []);
  });
});
