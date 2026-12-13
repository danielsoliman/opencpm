import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { isKept } from "../src/fields.ts";
import { committedReports, limitationsMarkdown, LIMITATIONS_FILE } from "../src/limitations.ts";
import { NOT_READ_GROUPS, type NotReadGroup } from "../src/notReadIssues.ts";

describe("AC 73: LIMITATIONS.md", () => {
  test("matches what the C09 rows and the not-read reports generate", () => {
    assert.equal(readFileSync(LIMITATIONS_FILE, "utf8"), limitationsMarkdown(committedReports()), "run pnpm --filter @opencpm/p6-xml limitations");
  });

  test("the never-read group carries a reason as its heading, and no issue", () => {
    assert.match(
      limitationsMarkdown([{ ProjectList: 1 }]),
      /\n### Dates and durations P6 calculates, and P6's internal IDs \(never read: P6 recalculates or replaces them\)\n/,
    );
    assert.doesNotMatch(readFileSync(new URL("../src/notReadIssues.ts", import.meta.url), "utf8"), /CPM-8\b/);
  });

  test("a group has an issue or a reason, never both and never neither", () => {
    type IsGroup<T> = T extends NotReadGroup ? true : false;
    const issue: IsGroup<{ issue: "CPM-1"; what: ""; elements: [] }> = true;
    const reason: IsGroup<{ reason: ""; what: ""; elements: [] }> = true;
    const both: IsGroup<{ issue: "CPM-1"; reason: ""; what: ""; elements: [] }> = false;
    const neither: IsGroup<{ what: ""; elements: [] }> = false;
    assert.deepEqual([issue, reason, both, neither], [true, true, false, false]);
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
