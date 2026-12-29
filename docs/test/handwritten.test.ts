import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, test } from "node:test";
import { exportP6Xml, importP6Xml, parseProject, readProjectFolder, readSchedule } from "opencpm";
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { NODE_RANGE_IN_WORDS } from "opencpm/node-range";
import { calculate } from "../../packages/lang/test/helpers/calculate.ts";
import comparison from "../../packages/p6-xml/fixtures/comparison.json" with { type: "json" };
import { LEFT_OUT, MATCHED_DATES, REAL_EXPORTS, TALLIED, TOTAL_MATCHED } from "../../packages/p6-xml/testkit/matchedDates.ts";
import { PACKAGE_MANIFEST, REPO } from "../gen/pages.ts";
import { run, withRunFolder } from "../gen/run.ts";
import {
  bashLines,
  commandsOf,
  cpmBlockCount,
  HANDWRITTEN,
  readPage,
  runInOrder,
  scriptBlockCount,
  shownFiles,
  shownScripts,
  typeCheckAsTypeScript,
  updatedFiles,
} from "./samples.ts";

const CLINIC = readProjectFolder(join(REPO, "examples/clinic"));
const INSTALL = "npm install opencpm";

const linksTo = (page: string, path: string) => page.includes(`](${path})`);

for (const path of HANDWRITTEN) {
  describe(path, () => {
    const page = readPage(path);
    const commands = commandsOf(page);
    const scripts = shownScripts(page);

    test("every cpm block is labeled with a clinic file, and equals it the first time the page shows it", () => {
      const files = shownFiles(page);
      assert.equal(files.length + updatedFiles(page).length, cpmBlockCount(page));
      for (const file of files) assert.deepEqual(file, CLINIC.find((clinicFile) => clinicFile.path === file.path), file.path);
    });

    test("every js block is a script named by its .mjs file, run with node, with its output shown", () => {
      assert.equal(scripts.length, scriptBlockCount(page));
      for (const script of scripts) {
        const ran = commands.find((command) => command.line === `node ${script.path}`);
        assert.notEqual(ran?.shown.output, undefined, script.path);
      }
    });

    test("every command line is the install, an opencpm command, or node running a script the page shows", () => {
      const allowed = new Set([INSTALL, ...scripts.map((script) => `node ${script.path}`)]);
      for (const line of bashLines(page)) assert.ok(allowed.has(line) || line.startsWith("npx opencpm "), line);
    });

    test("every command exits 0 and prints what the page shows", () => {
      const runs = runInOrder(commands, scripts);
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

test("every script on the hand-written pages has a name of its own and type-checks as TypeScript", () => {
  const scripts = HANDWRITTEN.flatMap((path) => shownScripts(readPage(path)));
  assert.ok(scripts.length > 0);
  assert.equal(new Set(scripts.map((script) => script.path)).size, scripts.length);
  const { status, stdout, stderr } = typeCheckAsTypeScript(scripts);
  assert.equal(status, 0, stdout + stderr);
});

const linesOf = (page: string) => commandsOf(page).map((command) => command.line);

describe("the landing page", () => {
  const landing = readPage("index.mdx");

  test("links to the published package's source and names its license", () => {
    const { repository, license }: { repository: { url: string }; license: string } =
      JSON.parse(readFileSync(PACKAGE_MANIFEST, "utf8"));
    const source = repository.url.replace(/^git\+/, "").replace(/\.git$/, "");
    assert.ok(landing.includes(`href="${source}"`));
    assert.equal(license, "Apache-2.0");
    assert.ok(landing.includes("Apache 2.0."));
  });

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

  test("the P6 comparison shows the tally of the real exports, in all and by column", () => {
    const shown = (count: number) => `<b>${count.toLocaleString("en-US")}</b>`;
    assert.ok(landing.includes(shown(TOTAL_MATCHED)));
    assert.ok(landing.includes("Every one matches to the minute."));
    for (const [column, date] of [["Early start", "earlyStart"], ["Early finish", "earlyFinish"], ["Late start", "lateStart"], ["Late finish", "lateFinish"]] as const) {
      assert.ok(landing.includes(`<span>${column}</span>${shown(MATCHED_DATES[date])}`), column);
    }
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

  test("checks the clinic with its output, schedules it and links the schedule page, then checks the update", () => {
    assert.deepEqual(linesOf(quickstart), ["npx opencpm check clinic", "npx opencpm schedule clinic", "npx opencpm check clinic"]);
    const [check, schedule] = commandsOf(quickstart);
    assert.notEqual(check?.shown.output, undefined);
    assert.deepEqual(schedule?.shown, {});
    assert.ok(linksTo(quickstart, "/commands/schedule"));
  });

  test("the update changes only the data date and progress, and moves the finish as the page says", () => {
    const updates = updatedFiles(quickstart);
    assert.deepEqual(updates.map(({ path }) => path), ["project.cpm", "foundations.cpm"]);
    const updated = CLINIC.map((file) => updates.find(({ path }) => path === file.path) ?? file);
    const beforeUpdate = updated.map(({ path, source }) => ({
      path,
      source: source.replace("data-date 2027-01-11", "data-date 2027-01-04").replace(/^ {4}progress .*\n/gm, ""),
    }));
    assert.deepEqual(beforeUpdate, CLINIC);

    const datesOf = (files: typeof CLINIC) => {
      const { schedule } = parseProject(files);
      assert.ok(schedule);
      const dates = calculate(schedule);
      assert.ok(dates.calculated);
      return dates;
    };
    assert.equal(datesOf(CLINIC).project.finish, "2027-01-20T16:00");
    const after = datesOf(updated);
    assert.equal(after.project.finish, "2027-01-21T16:00");
    assert.ok(quickstart.includes("The finish moved from January 20 to January 21"));
    const footings = after.activities.find(({ id }) => id === "A1020");
    assert.ok(footings?.result === "scheduled");
    assert.equal(footings.totalFloatHours, 8);
    assert.ok(quickstart.includes("the footings still have one day of float"));
  });
});

describe("Update a schedule with field dates", () => {
  const updating = readPage("update-with-field-dates.mdx");

  function scheduledIn(files: readonly { path: string; source: string }[]) {
    const { schedule } = parseProject(files);
    assert.ok(schedule);
    const dates = calculate(schedule);
    assert.ok(dates.calculated);
    const activity = (id: string) => {
      const result = dates.activities.find((entry) => entry.id === id);
      assert.ok(result?.result === "scheduled");
      return { start: result.earlyStart, finish: result.earlyFinish, daysLeft: result.durations.remainingHours / 8, critical: result.critical };
    };
    return { finish: dates.project.finish, activity, codes: dates.diagnostics.map(({ code }) => code) };
  }

  const updates = updatedFiles(updating);
  const [firstProject, firstDates, secondProject, dateLeftBehind, newDate] = updates;
  const withFiles = (...changed: (typeof firstProject)[]) => CLINIC.map((file) => changed.find((update) => update?.path === file.path) ?? file);

  test("checks the clinic three times, showing what each one prints", () => {
    assert.deepEqual(linesOf(updating), Array.from({ length: 3 }, () => "npx opencpm check clinic"));
    for (const command of commandsOf(updating)) assert.notEqual(command.shown.output, undefined);
    assert.deepEqual(updates.map(({ path }) => path), ["project.cpm", "foundations.cpm", "project.cpm", "foundations.cpm", "foundations.cpm"]);
  });

  test("the first update gives the days remaining and the finish the page names", () => {
    const { finish, activity } = scheduledIn(withFiles(firstProject, firstDates));
    assert.deepEqual([activity("A1020").daysLeft, activity("A1030").daysLeft], [4, 6]);
    assert.deepEqual([activity("A1030").start, activity("A1030").finish], ["2027-01-11T07:00", "2027-01-19T16:00"]);
    assert.equal(scheduledIn(CLINIC).finish, "2027-01-20T16:00");
    assert.equal(finish, "2027-01-22T16:00");
    assert.ok(updating.includes("The footings have 4 days remaining, the work time from the data date to January 14."));
    assert.ok(updating.includes("The plumbing takes its 6 days, from January 11 to January 19 with the holiday on January 18 off."));
    assert.ok(updating.includes("from January 20 to January 22"));
  });

  test("only the update with the date that passed gives the red warning, and its finish is the day too early the page says", () => {
    const passed = scheduledIn(withFiles(secondProject, dateLeftBehind));
    const cleared = scheduledIn(withFiles(secondProject, newDate));
    assert.ok(passed.codes.includes("C0705"));
    assert.ok(!cleared.codes.includes("C0705"));
    assert.equal(passed.activity("A1020").daysLeft, 0);
    assert.deepEqual([passed.finish, cleared.finish], ["2027-01-26T16:00", "2027-01-27T16:00"]);
    assert.deepEqual(cleared.activity("A1020"), { start: "2027-01-19T07:00", finish: "2027-01-22T16:00", daysLeft: 4, critical: true });
    assert.ok(updating.includes("The January 26 finish can't be trusted."));
    assert.ok(updating.includes("the project finish is January 27, a day later"));
  });

  test("an expected finish on the plumbing before it starts loses the days the excavation slips", () => {
    assert.ok(firstDates);
    const { path, source } = firstDates;
    const complete = "progress complete 2027-01-04 2027-01-08";
    const plumbing = `A1030 "Underground Plumbing" 6d\n    preds A1010 FS\n`;
    assert.ok(source.includes(complete) && source.includes(plumbing));
    const dated = source.replace(plumbing, `${plumbing}    expected-finish 2027-01-19\n`);
    const plumbingWhen = (excavation: string) => {
      const { activity, codes } = scheduledIn(withFiles(firstProject, { path, source: dated.replace(complete, excavation) }));
      const { start, daysLeft } = activity("A1030");
      return { start, daysLeft, codes: codes.filter((code) => code.startsWith("C07")) };
    };
    assert.deepEqual(plumbingWhen(complete), { start: "2027-01-11T07:00", daysLeft: 6, codes: [] });
    assert.deepEqual(plumbingWhen("progress started 2027-01-04 remaining 3d"), { start: "2027-01-14T07:00", daysLeft: 3, codes: [] });
    assert.deepEqual(plumbingWhen("progress started 2027-01-04 remaining 8d"), { start: "2027-01-22T07:00", daysLeft: 0, codes: ["C0706"] });
    assert.ok(updating.includes("If the excavation still had 3 days left, the plumbing would start January 14 and still finish January 19, in 3 days. If it had 8 days left, the plumbing couldn't start until January 22, and it would have 0 days."));
  });

  test("the Quickstart links it, and it links the language reference and the import page", () => {
    assert.ok(linksTo(readPage("quickstart.mdx"), "/update-with-field-dates"));
    for (const anchor of ["#expected-finish", "#activities-that-havent-started", "#what-p6-does-with-the-date"]) assert.ok(linksTo(readPage("importing-from-p6.mdx"), `/update-with-field-dates${anchor}`), anchor);
    for (const path of ["/language#expected-finish", "/importing-from-p6", "/diagnostics"]) assert.ok(linksTo(updating, path), path);
  });
});

describe("Why your AI needs OpenCPM", () => {
  const why = readPage("ai-scheduling-without-opencpm.mdx");
  const clinicSchedule = (files: typeof CLINIC) => {
    const { schedule } = parseProject(files);
    assert.ok(schedule);
    return schedule;
  };

  test("the landing page links it", () => {
    assert.ok(linksTo(readPage("index.mdx"), "/ai-scheduling-without-opencpm"));
  });

  test("the medical office has the activities, relationships, finish and critical path the page names", () => {
    const office = readProjectFolder(join(REPO, "examples/medical-office"));
    const schedule = clinicSchedule(office);
    const relationships = schedule.activities.reduce((sum, activity) => sum + activity.predecessors.length, 0);
    const dates = calculate(schedule);
    assert.ok(dates.calculated && dates.criticalPath);
    assert.equal(dates.project.finish, "2028-01-27T16:00");
    assert.ok(why.includes(`with ${schedule.activities.length} activities and ${relationships} relationships`));
    assert.ok(why.includes(`It finishes January 27, 2028, with ${dates.criticalPath.length} critical activities.`));
    assert.ok(why.includes(`dates and float right, of ${(schedule.activities.length * 6).toLocaleString("en-US")}`));
  });

  test("without its holidays the medical office finishes January 19, with as many activities moved as the page says", () => {
    const office = readProjectFolder(join(REPO, "examples/medical-office"));
    const noHolidays = office.map(({ path, source }) => ({ path, source: source.replace(/^ {4}holiday .*\n/gm, "") }));
    assert.notDeepEqual(noHolidays, office);
    const withHolidays = calculate(clinicSchedule(office));
    const without = calculate(clinicSchedule(noHolidays));
    assert.ok(withHolidays.calculated && without.calculated);
    assert.equal(without.project.finish, "2028-01-19T16:00");
    const fields = ["earlyStart", "earlyFinish", "lateStart", "lateFinish", "totalFloatHours"] as const;
    const moved = withHolidays.activities.filter((activity) => {
      const other = without.activities.find((entry) => entry.id === activity.id);
      assert.ok(activity.result === "scheduled" && other?.result === "scheduled");
      return fields.some((field) => activity[field] !== other[field]);
    });
    assert.ok(why.includes(`this schedule finishes January 19 instead of January 27, and ${moved.length} of the ${withHolidays.activities.length} activities move`));
  });

  test("the real export is the p09 fixture, with the activities, progress, data date and compared dates the page names", () => {
    const { read } = importP6Xml(gunzipSync(readFileSync(join(REPO, "packages/p6-xml/fixtures/p09.xml.gz"))).toString("utf8"));
    assert.ok(read);
    const { activities, project } = read.schedule;
    const withStatus = (status: string) => activities.filter((activity) => activity.progress.status === status).length;
    assert.equal(project.dataDate, "2026-06-17T00:00");
    assert.ok(why.includes(`${activities.length} activities, ${withStatus("complete")} complete and ${withStatus("in-progress")} in progress, with a data date of June 17, 2026`));
    const { matchedDates } = comparison.p09;
    assert.ok(Object.values(matchedDates).every((count) => count === matchedDates.earlyStart));
    assert.ok(why.includes(`scored the answers against ${(4 * matchedDates.earlyStart).toLocaleString("en-US")} of them`));
    const calculated = calculate(read.schedule);
    const p6Dated = activities.filter(
      (activity) => activity.progress.status !== "complete" && activity.constraint?.kind !== "as-late-as-possible" && read.activities.get(activity.id)?.stored.earlyStart !== undefined,
    );
    const matched = p6Dated.flatMap((activity) => {
      const result = calculated.activities.find((entry) => entry.id === activity.id);
      const stored = read.activities.get(activity.id)?.stored;
      assert.ok(result?.result === "scheduled" && stored, activity.id);
      return (["earlyStart", "earlyFinish", "lateStart", "lateFinish"] as const).filter((field) => result[field] === stored[field]);
    });
    assert.equal(matched.length, 4 * matchedDates.earlyStart);
    assert.ok(why.includes(`OpenCPM matched all ${matched.length.toLocaleString("en-US")} of P6's dates.`));
  });

  test("each P6 XML block is a piece of the clinic's export, and the line counts are the clinic's", () => {
    const { xml } = exportP6Xml(clinicSchedule(CLINIC));
    assert.ok(xml);
    const blocks = [...why.matchAll(/^```xml P6 XML\n([\s\S]*?)^```$/gm)].map(([, body = ""]) => body);
    assert.equal(blocks.length, 2);
    for (const body of blocks) assert.ok(xml.includes(body.replace(/^/gm, "    ")), body);
    const lines = (text: string) => text.trimEnd().split("\n").length;
    const cpmLines = CLINIC.reduce((sum, file) => sum + lines(file.source), 0);
    assert.ok(why.includes(`The whole clinic is ${cpmLines} lines of \`.cpm\`. As P6 XML it's ${lines(xml)} lines.`));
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

  test("imports the reader's own export, checks it, schedules it and compares the dates, never naming the clinic", () => {
    assert.deepEqual(linesOf(checking), [
      "npx opencpm import p6-xml my-schedule.xml my-schedule",
      "npx opencpm check my-schedule",
      "npx opencpm schedule my-schedule",
      "node check-dates.mjs",
    ]);
    assert.deepEqual(commandsOf(checking).slice(0, 3).map((command) => command.shown), [{}, {}, {}]);
    assert.ok(!/clinic/i.test(checking));
  });

  test("links the Quickstart, the schedule page, the library guide and Limitations", () => {
    for (const path of ["/quickstart", "/commands/schedule", "/library", "/limitations"]) assert.ok(linksTo(checking, path), path);
  });

  const checkDatesAfter = (pattern: RegExp, replacement: string) =>
    withRunFolder((folder) => {
      const [script] = shownScripts(checking);
      assert.ok(script);
      const exportFile = join(folder, "my-schedule.xml");
      const xml = readFileSync(exportFile, "utf8");
      const edited = xml.replace(pattern, replacement);
      assert.notEqual(edited, xml);
      writeFileSync(exportFile, edited);
      writeFileSync(join(folder, script.path), script.source);
      const { status, stdout, stderr } = run("node", [script.path], folder);
      assert.equal(status, 0, stderr);
      return stdout.trimEnd().split("\n");
    });

  test("the script lists an activity whose duration changed without scheduling again, as the page shows it", () => {
    const [matches, stale, , , , ...listed] = checkDatesAfter(/(<Id>A1020<\/Id>[\s\S]*?<PlannedDuration>)48\.0/, "$180.0");
    assert.deepEqual([matches, stale], ["matches       5", "stale         1"]);
    assert.equal(listed.length, 1);
    assert.ok(checking.includes(`\`${listed[0]}\``), listed[0]);
  });

  test("the script names the relationship, the constraint and the data date P6's dates don't fit", () => {
    const lag = checkDatesAfter(/(<Lag>)16\.0/, "$140.0");
    assert.ok(lag.includes("A1020 stale: relationship from A1010 SS"), lag.join("\n"));
    const dataDate = checkDatesAfter(/(<DataDate>2027-01-)04/, "$105");
    assert.ok(dataDate.includes("A1010 stale: data date"), dataDate.join("\n"));
    const constraint = checkDatesAfter(/(?=<Id>A1030<\/Id>)/, "<PrimaryConstraintDate>2027-01-20T07:00:00</PrimaryConstraintDate><PrimaryConstraintType>Start On or After</PrimaryConstraintType>");
    assert.ok(constraint.includes("A1030 stale: constraint start-on-or-after"), constraint.join("\n"));
  });

  test("the script names an expected finish entered without scheduling again", () => {
    const listed = checkDatesAfter(/(?=<Id>A1020<\/Id>)/, "<ExpectedFinishDate>2027-01-20T16:00:00</ExpectedFinishDate>");
    assert.ok(listed.includes("A1020 stale: expected finish 2027-01-20T16:00"), listed.join("\n"));
  });

  test("the script lists the dates of the activity a deleted relationship moved, as unexplained", () => {
    const listed = checkDatesAfter(/<Relationship>(?:(?!<\/Relationship>)[\s\S])*<SuccessorActivityObjectId>2837329<[\s\S]*?<\/Relationship>/, "");
    assert.ok(listed.includes("A1030 unexplained: earlyStart is 2027-01-08T07:00 in P6, 2027-01-04T07:00 in OpenCPM"), listed.join("\n"));
  });

  test("the script lists an activity whose At Completion differs, in hours", () => {
    const [, , unexplained, , , ...listed] = checkDatesAfter(/(?=<Id>A1020<\/Id>)/, "<AtCompletionDuration>56.0</AtCompletionDuration>");
    assert.equal(unexplained, "unexplained   1");
    assert.deepEqual(listed, ["A1020 unexplained: atCompletion is 56h in P6, 48h in OpenCPM"]);
  });

  test("says how many real exports the tests run, that one is left out of the count, and why", () => {
    assert.ok(checking.includes(`runs against ${REAL_EXPORTS.length} real P6 exports`));
    assert.equal(REAL_EXPORTS.length - TALLIED.length, 1);
    assert.ok(checking.includes("One export is left out of the count of matching dates, because its logic appears to have changed after P6 last scheduled it."));
    const [unexplained, ...others] = comparison[LEFT_OUT].unexplained;
    assert.deepEqual(others, []);
    assert.equal(unexplained?.throwsOff.length, 8);
    assert.ok(checking.includes("it throws off the late dates of eight others"));
  });
});

describe("Read a P6 XML file in JavaScript", () => {
  const reading = readPage("read-p6-xml-in-javascript.mdx");

  test("installs with npm, reads the clinic's P6 export, then calculates it and compares it with P6", () => {
    assert.ok(bashLines(reading).includes(INSTALL));
    assert.deepEqual(linesOf(reading), ["node read-p6.mjs", "node compare-with-p6.mjs"]);
    for (const script of shownScripts(reading)) assert.ok(script.source.includes('importP6Xml(readFileSync("clinic-p6.xml", "utf8"))'), script.path);
  });

  test("says a file OpenCPM can't import gives diagnostics, and a thrown error is a bug", () => {
    assert.ok(reading.includes("An error thrown on a file's text is a bug in OpenCPM."));
    assert.ok(!reading.includes("`importP6Xml` throws."));
  });

  test("the comparison shows every clinic activity with the same dates as P6", () => {
    const { read } = importP6Xml(readFileSync(join(REPO, "packages/p6-xml/test/clinic-from-p6.xml"), "utf8"));
    assert.ok(read);
    const rows = commandsOf(reading).at(-1)?.shown.output?.trimEnd().split("\n").slice(1);
    assert.equal(rows?.length, read.schedule.activities.length);
    for (const row of rows) assert.match(row, / {2}same as P6$/);
  });

  test("the comparison marks an activity P6 stored no dates for, and never calls it the same", () => {
    const script = shownScripts(reading).find(({ path }) => path === "compare-with-p6.mjs");
    assert.ok(script);
    const { status, stdout, stderr } = withRunFolder((folder) => {
      const exportFile = join(folder, "clinic-p6.xml");
      const withoutDates = readFileSync(exportFile, "utf8").replace(
        /(<Activity>(?:(?!<\/Activity>)[\s\S])*?<Id>A1020<\/Id>(?:(?!<\/Activity>)[\s\S])*?<\/Activity>)/,
        (activity) => activity.replaceAll(/ *<((?:Remaining)?(?:Early|Late)(?:Start|Finish)Date)>[^<]*<\/\1>\n/g, ""),
      );
      assert.equal(withoutDates.match(/<(Remaining)?(Early|Late)(Start|Finish)Date>/g)?.length, 40);
      writeFileSync(exportFile, withoutDates);
      writeFileSync(join(folder, script.path), script.source);
      return run("node", [script.path], folder);
    });
    assert.equal(status, 0, stderr);
    const verdicts = Object.fromEntries(stdout.trimEnd().split("\n").slice(1).map((row) => [row.slice(0, 5), row.split("  ").at(-1)]));
    assert.deepEqual(verdicts, {
      A1010: "same as P6",
      A1020: "no dates from P6",
      A1030: "same as P6",
      A1040: "same as P6",
      M1000: "same as P6",
      M1090: "same as P6",
    });
  });

  test("the imported schedule saves as JSON and readSchedule reads it back", () => {
    const { read } = importP6Xml(readFileSync(join(REPO, "packages/p6-xml/test/clinic-from-p6.xml"), "utf8"));
    assert.ok(read);
    assert.deepEqual(readSchedule(JSON.parse(JSON.stringify(read.schedule))), { schedule: read.schedule, diagnostics: [] });
  });

  test("links the Quickstart, Importing from P6, Checking against P6, the other how-to, the library guide and Limitations", () => {
    for (const path of ["/quickstart", "/importing-from-p6", "/checking-against-p6", "/critical-path-in-javascript", "/library", "/limitations"]) {
      assert.ok(linksTo(reading, path), path);
    }
  });
});

describe("Calculate the critical path in JavaScript", () => {
  const calculating = readPage("critical-path-in-javascript.mdx");

  test("installs with npm and runs one script, a schedule written as data", () => {
    assert.ok(bashLines(calculating).includes(INSTALL));
    assert.deepEqual(linesOf(calculating), ["node critical-path.mjs"]);
    const [script] = shownScripts(calculating);
    assert.ok(script);
    assert.ok(script.source.includes("readSchedule({"));
    assert.ok(!script.source.includes("readFileSync"));
  });

  test("shows the clinic's finish, critical path and warnings as the Quickstart's files calculate them", () => {
    const { schedule } = parseProject(CLINIC);
    assert.ok(schedule);
    const dates = calculate(schedule);
    assert.ok(dates.calculated && dates.criticalPath);
    const [ran] = commandsOf(calculating);
    assert.ok(ran);
    assert.ok(ran.shown.output?.startsWith(`Finish: ${dates.project.finish}\nCritical path: ${dates.criticalPath.join(", ")}\n`));
    assert.equal(ran.shown.messages, dates.diagnostics.map((diagnostic) => `${diagnostic.code} ${diagnostic.message}\n`).join(""));
  });

  test("links the Quickstart, Checking against P6, the other how-to, the language, the schedule page, the library guide and Limitations", () => {
    for (const path of ["/quickstart", "/checking-against-p6", "/read-p6-xml-in-javascript", "/language", "/commands/schedule", "/library", "/limitations"]) {
      assert.ok(linksTo(calculating, path), path);
    }
  });
});
