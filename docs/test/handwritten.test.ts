import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, test } from "node:test";
import { calculate, importP6Xml, parseProject, readProjectFolder } from "opencpm";
import { readFileSync } from "node:fs";
import { NODE_RANGE_IN_WORDS } from "opencpm/node-range";
import p6Counts from "../../packages/p6-xml/fixtures/counts.json" with { type: "json" };
import { REPO } from "../gen/pages.ts";
import { bashLines, commandsOf, cpmBlockCount, HANDWRITTEN, readPage, runInOrder, shownFiles } from "./samples.ts";

const CLINIC = readProjectFolder(join(REPO, "examples/clinic"));
const INSTALL = "npm install opencpm";

const linksTo = (page: string, path: string) => page.includes(`](${path})`);

for (const path of HANDWRITTEN) {
  describe(path, () => {
    const page = readPage(path);
    const commands = commandsOf(page);

    test("every cpm block is labeled with a clinic file and equals it", () => {
      const files = shownFiles(page);
      assert.equal(files.length, cpmBlockCount(page));
      for (const file of files) assert.deepEqual(file, CLINIC.find((clinicFile) => clinicFile.path === file.path), file.path);
    });

    test("every command line starts npx opencpm", () => {
      for (const line of bashLines(page)) assert.ok(line === INSTALL || line.startsWith("npx opencpm "), line);
    });

    test("every command exits 0 and prints what the page shows", () => {
      const runs = runInOrder(commands);
      commands.forEach((command, index) => {
        const run = runs[index];
        assert.ok(run, command.line);
        assert.equal(run.status, 0, `${command.line}\n${run.stderr}`);
        if (command.shown.output !== undefined) assert.equal(command.shown.output, run.stdout, command.line);
        if (command.shown.messages !== undefined) assert.equal(command.shown.messages, run.stderr, command.line);
      });
    });
  });
}

const linesOf = (page: string) => commandsOf(page).map((command) => command.line);

describe("the landing page", () => {
  const landing = readPage("index.mdx");

  test("shows foundations.cpm beside check's output", () => {
    assert.deepEqual(
      shownFiles(landing).map((file) => file.path),
      ["foundations.cpm"],
    );
    const [check] = commandsOf(landing);
    assert.equal(check?.line, "npx opencpm check clinic");
    assert.notEqual(check?.shown.output, undefined);
  });

  test("the Gantt shows the clinic's January 2027 dates and total float in source order", () => {
    const rows = /<Clinic rows=\{(\[[\s\S]*?\])\}/.exec(landing)?.[1];
    assert.ok(rows);
    const { schedule } = parseProject(CLINIC);
    assert.ok(schedule);
    const dates = calculate(schedule);
    assert.ok(dates.calculated);
    const day = (date: string) => {
      assert.match(date, /^2027-01-/);
      return Number(date.slice(8, 10));
    };
    const expected = schedule.activities.map(({ id, name }) => {
      const activity = dates.activities.find((entry) => entry.id === id);
      assert.ok(activity?.result === "scheduled");
      return {
        id, name,
        start: day(activity.earlyStart),
        finish: day(activity.earlyFinish),
        float: activity.totalFloatHours / 8,
      };
    });
    assert.deepEqual(JSON.parse(rows), expected);
  });

  test("shows the install line and links the Quickstart, the reference and llms.txt", () => {
    assert.ok(bashLines(landing).includes(INSTALL));
    for (const path of ["/quickstart", "/language", "/library", "/llms.txt"]) assert.ok(linksTo(landing, path), path);
  });

  test("the demo chat explains the clinic finish, driving relationship and footing float", () => {
    const { schedule } = parseProject(CLINIC);
    assert.ok(schedule);
    const dates = calculate(schedule);
    assert.ok(dates.calculated);
    const slab = dates.activities.find((entry) => entry.id === "A1040");
    const footings = dates.activities.find((entry) => entry.id === "A1020");
    assert.ok(slab?.result === "scheduled" && footings?.result === "scheduled");
    assert.equal(dates.project.finish, "2027-01-20T16:00");
    assert.deepEqual(slab.drivenBy, [{ kind: "relationship", predecessor: "A1030", type: "FS" }]);
    assert.equal(footings.totalFloatHours, 8);
    assert.match(landing, /answer="[^"]*January 20\. Underground plumbing drives the slab pour\. The footing crew has one workday of float\."/);
  });

  test("the extra workday of underground plumbing moves the finish as shown", () => {
    const { schedule } = parseProject(CLINIC.map(({ path, source }) => ({
      path,
      source: source.replace('A1030 "Underground Plumbing" 5d', 'A1030 "Underground Plumbing" 6d'),
    })));
    assert.ok(schedule);
    const dates = calculate(schedule);
    assert.ok(dates.calculated);
    assert.equal(dates.project.finish, "2027-01-21T16:00");
    const plumbing = dates.activities.find((entry) => entry.id === "A1030");
    const slab = dates.activities.find((entry) => entry.id === "A1040");
    assert.ok(plumbing?.result === "scheduled" && slab?.result === "scheduled");
    assert.equal(plumbing.earlyFinish, "2027-01-15T16:00");
    assert.equal(slab.earlyStart, "2027-01-19T07:00");
    for (const row of ["Underground Plumbing finish</span><span>Jan 14</span><b>Jan 15</b>", "Pour Slab on Grade start</span><span>Jan 15</span><b>Jan 19</b>", "Foundations Complete</span><span>Jan 20</span><b>Jan 21</b>"]) {
      assert.ok(landing.includes(row), row);
    }
  });

  test("the P6 comparison counts the real exports and excludes the sample clinic", () => {
    const { "clinic-from-p6": clinic, ...exports } = p6Counts;
    const matched = (field: keyof typeof clinic.compared) =>
      Object.values(exports).reduce((sum, { compared }) => sum + compared[field], 0).toLocaleString("en-US");
    const total = Object.values(exports).flatMap(({ compared }) => Object.values(compared)).reduce((sum, count) => sum + count, 0);
    assert.ok(landing.includes(`<b>${total.toLocaleString("en-US")}</b>`));
    assert.ok(landing.includes("Every one matches to the minute."));
    for (const [column, field] of [["Early start", "earlyStart"], ["Early finish", "earlyFinish"], ["Late start", "lateStart"], ["Late finish", "lateFinish"]] as const) {
      assert.ok(landing.includes(`<span>${column}</span><b>${matched(field)}</b>`), column);
    }
    assert.ok(Object.keys(exports).length > 0);
    assert.ok(linksTo(landing, "/checking-against-p6"));
  });

  test("each prompt names OpenCPM in 60 words or fewer, with no link", () => {
    const examples: unknown[] = [...landing.matchAll(/ examples=\{(\[.*\])\}/g)].flatMap(([, list = ""]) => JSON.parse(list));
    const prompts = examples.map((example) => {
      assert.ok(typeof example === "object" && example !== null && "prompt" in example && typeof example.prompt === "string");
      return example.prompt;
    });
    assert.equal(prompts.length, 8);
    for (const prompt of prompts) {
      assert.ok(prompt.includes("OpenCPM"), prompt);
      assert.ok(!prompt.includes("http"), prompt);
      assert.ok(prompt.split(/\s+/).length <= 60, prompt);
    }
  });

  test("has a line for AI agents naming /language and /library", () => {
    assert.ok(landing.split("\n").some((line) => linksTo(line, "/language") && linksTo(line, "/library") && line.includes("`.cpm`")));
  });
});

describe("the Quickstart", () => {
  const quickstart = readPage("quickstart.mdx");

  test("shows every clinic file", () => {
    assert.deepEqual(shownFiles(quickstart), CLINIC);
  });

  test("installs with npm and names the Node versions the package supports", () => {
    assert.ok(bashLines(quickstart).includes(INSTALL));
    assert.ok(quickstart.includes(NODE_RANGE_IN_WORDS));
  });

  test("checks the clinic with its output, then schedules it and links the schedule page", () => {
    assert.deepEqual(linesOf(quickstart), ["npx opencpm check clinic", "npx opencpm schedule clinic"]);
    const [check, schedule] = commandsOf(quickstart);
    assert.notEqual(check?.shown.output, undefined);
    assert.deepEqual(schedule?.shown, {});
    assert.ok(linksTo(quickstart, "/commands/schedule"));
  });
});

describe("Importing from P6", () => {
  const importing = readPage("importing-from-p6.mdx");

  test("imports the clinic's P6 export, checks it and exports it back", () => {
    assert.deepEqual(linesOf(importing), [
      "npx opencpm import p6-xml clinic-p6.xml clinic-from-p6",
      "npx opencpm check clinic-from-p6",
      "npx opencpm export p6-xml clinic-from-p6 > clinic.xml",
    ]);
  });

  test("shows every output, the export folded with its two C1002 lines", () => {
    const [imported, checked, exported] = commandsOf(importing);
    assert.notEqual(imported?.shown.output, undefined);
    assert.notEqual(checked?.shown.output, undefined);
    assert.match(importing, /<Accordion title="[^"]+">\n\n```text Output\n<\?xml/);
    assert.equal(exported?.shown.messages?.match(/ C1002 /g)?.length, 2);
  });

  test("links the import page and Limitations", () => {
    assert.ok(linksTo(importing, "/commands/import-p6-xml"));
    assert.ok(linksTo(importing, "/limitations"));
  });
});

describe("Checking against P6", () => {
  const checking = readPage("checking-against-p6.mdx");

  test("imports the reader's own export, checks it and schedules it, with no clinic output shown", () => {
    assert.deepEqual(linesOf(checking), [
      "npx opencpm import p6-xml my-schedule.xml my-schedule",
      "npx opencpm check my-schedule",
      "npx opencpm schedule my-schedule",
    ]);
    assert.deepEqual(commandsOf(checking).map((command) => command.shown), [{}, {}, {}]);
    assert.ok(!/clinic/i.test(checking));
  });

  test("links the Quickstart, the schedule page, the library guide and Limitations", () => {
    for (const path of ["/quickstart", "/commands/schedule", "/library", "/limitations"]) assert.ok(linksTo(checking, path), path);
  });

  test("the public API hands back P6's stored dates, and none differs for the clinic", () => {
    const { read } = importP6Xml(readFileSync(join(REPO, "packages/p6-xml/test/clinic-from-p6.xml"), "utf8"));
    assert.ok(read);
    const dates = calculate(read.schedule);
    assert.ok(dates.calculated);
    const fields = ["earlyStart", "earlyFinish", "lateStart", "lateFinish"] as const;
    const differing = dates.activities.flatMap((activity) => {
      const stored = read.activities.get(activity.id)?.stored;
      assert.ok(stored && activity.result === "scheduled", activity.id);
      return fields.filter((field) => stored[field] !== activity[field]).map((field) => `${activity.id} ${field}`);
    });
    assert.deepEqual(differing, []);
  });
});
