---
title: "Using OpenCPM in code"
description: "Install the opencpm package and call it from JavaScript or TypeScript: read a schedule, calculate it, and import and export P6 XML."
---

Schedule as code. `opencpm` reads CPM schedules written as `.cpm` text and calculates them the way P6 does: early and late dates, total and free float, and the critical path. It writes schedules back as text, and imports and exports P6 XML. One package holds the library, its types and the `opencpm` command. The library runs in Node, in a browser, and in any JavaScript sandbox.

This guide is written for coding agents. The language itself is described in `LANGUAGE.md`, next to this file (section 9). Read it before writing `.cpm`. The docs are at https://opencpm.dev.

## 1. Install

```sh
npm install opencpm
```

It needs Node 22.18 or later on the 22 line, or Node 24.2 or later. The package also gives you the `opencpm` command:

```sh
npx opencpm check <folder>
npx opencpm schedule <folder>
npx opencpm import p6-xml <file.xml> <new-folder>
npx opencpm export p6-xml <folder>
```

`check` prints the diagnostics, the finish, the activity count, the critical path, and a list of the expected finishes when there are any. `schedule` prints the calculated JSON, as P6 would calculate it. `import p6-xml` turns a P6 XML file into `.cpm` files in a new or empty folder, and lists what it didn't bring in. `export p6-xml` prints the schedule as P6 XML for P6 to import and calculate.

## 2. Read a folder and calculate it

A project is a folder of `.cpm` files. `readProjectFolder` reads them (it needs Node). `parseProject` turns them into a `Schedule`, and `calculate` works out its dates, float and critical path. Neither throws on a bad schedule: problems come back as diagnostics, each with a stable code you can look up in `diagnosticCodes`.

```ts
import { calculate, diagnosticCodes, parseProject, readProjectFolder } from "opencpm";

const { schedule, diagnostics } = parseProject(readProjectFolder("."));
for (const diagnostic of diagnostics) {
  console.error(diagnostic.code, diagnosticCodes[diagnostic.code].summary, diagnostic.message);
}
if (!schedule) process.exit(1);

const dates = calculate(schedule);
console.log(dates.calculated ? `Finish: ${dates.project.finish}` : "Not calculated");
```

`parseProject` returns a `schedule` only when nothing is wrong. Otherwise it returns every error it found, each located by file and line, or by a path in the data when no single line holds it. `calculate` adds warnings, such as open ends, and limitations: things OpenCPM doesn't calculate yet. When `calculated` is `false`, its diagnostics say why.

One warning needs an answer from the user: C0705, an activity that isn't complete and whose expected finish isn't after the data date. It has 0 days remaining, so unfinished work looks finished. Ask for a new date, or whether the activity is complete. Never make one up.

Show the user C0706 too: logic or a start constraint holds an activity past its expected finish. If its start is held until after the date, it also has 0 days remaining, and the dates after it can be too early. If an FF or SF holds its finish, it keeps its remaining duration and finishes late.

## 3. Print the critical path with total float

Durations and lags are counted in work minutes, and float in work hours. `formatWorkTime` spells a count of minutes the way `.cpm` writes it, such as `2d4h` or `-1d`, a day being the calendar's `hoursPerDay`.

```ts
import { calculate, formatWorkTime, parseProject, readProjectFolder } from "opencpm";

const { schedule, diagnostics } = parseProject(readProjectFolder("."));
if (!schedule) throw new Error(diagnostics.map((diagnostic) => diagnostic.message).join("\n"));

const dates = calculate(schedule);
const hoursPerDay = new Map(schedule.calendars.map((calendar) => [calendar.id, calendar.hoursPerDay]));
const activities = new Map(schedule.activities.map((activity) => [activity.id, activity]));
const results = new Map(dates.activities.map((result) => [result.id, result]));

for (const id of dates.criticalPath ?? []) {
  const result = results.get(id);
  if (result?.result !== "scheduled") continue;
  const calendar = activities.get(id)?.calendar ?? schedule.project.calendar;
  const shown = formatWorkTime(Math.round(result.totalFloatHours * 60), hoursPerDay.get(calendar) ?? 8);
  console.log(`${id}  ${result.earlyStart}  ${result.earlyFinish}  ${shown}`);
}
```

`criticalPath` is there when the project's critical setting is a float threshold, which is the default (`critical float-at-most 0d`). Each activity's result also carries `critical`, its free float, its drivers and its `durations`: Planned, Remaining, Actual and At Completion in work hours, and `durationPercentComplete`. At Completion is Actual plus Remaining. For the work left on an activity, read `durations.remainingHours`: in the `Schedule`, an activity in progress has `remaining` or `expectedFinish`, never both.

### A level of effort's dates

A level of effort gets its dates from the activities it's linked to, so it has its own kind of result, `level-of-effort`. Its `status` says which dates it has:

| `status` | What comes with it |
| -- | -- |
| `not-started` | Early and late dates, and `totalFloatHours` |
| `in-progress` | The same, plus `actualStart` |
| `complete` | `actualStart` and `actualFinish` only |

```ts
import { calculate, parseProject, readProjectFolder } from "opencpm";

const { schedule } = parseProject(readProjectFolder("."));
if (!schedule) process.exit(1);

for (const activity of calculate(schedule).activities) {
  if (activity.result !== "level-of-effort") continue;
  const start = activity.status === "not-started" ? activity.earlyStart : activity.actualStart;
  const finish = activity.status === "complete" ? activity.actualFinish : activity.earlyFinish;
  const setBy = activity.finishSetBy.map((by) => ("activity" in by ? `${by.activity} ${by.type}` : by.kind));
  console.log(`${activity.id}  ${start}  ${finish}  finish set by ${setBy.join(", ")}`);
}
```

- **Its relationships decide the `status`**, so it can differ from its `progress` line. A typed start counts only when no relationship sets its start, and `progress complete` keeps its typed dates. C0708 warns when a typed start isn't the one used.
- **`durations`** holds Remaining, Actual and At Completion. It has no Planned and no `durationPercentComplete`.
- **`startSetBy` and `finishSetBy`** list every relationship that gives the date used, ties included, each with a `kind` of `predecessor` or `successor`. When no relationship sets the date, the one entry is `typed`, `data-date` (start only) or `own-start` (finish only: it finishes when it starts).
- **It's never critical and has no free float**, so it isn't in `criticalPath`. It doesn't move the project finish either, but its dates do count in its WBS.
- **Show the user C0608**: the level of effort has no relationship to its start or its finish, so that date isn't tied to any work.
- **One that needs the early dates of an As Late As Possible activity is `not-calculated`**, with C0912. So is an open one linked to it.

## 4. Check a schedule built as data

`readSchedule` checks data built in code, or loaded from JSON, with the same checks `parseProject` runs on text, and fills in defaults. `ScheduleInput` types that data, and `schemas/schedule.schema.json` describes the same shape as JSON Schema.

```ts
import { calculate, readSchedule, type ScheduleInput } from "opencpm";

const workday = [
  { start: "07:00", end: "11:00" },
  { start: "12:00", end: "16:00" },
];

const input: ScheduleInput = {
  project: {
    name: "Pump Station",
    id: "PUMP",
    start: "2027-03-01T00:00",
    dataDate: "2027-03-01T00:00",
    calendar: "5day",
    options: { outOfSequence: "progress-override" },
  },
  calendars: [{ id: "5day", name: "Standard 5-Day", hoursPerDay: 8, week: { mon: workday, tue: workday, wed: workday, thu: workday, fri: workday } }],
  activities: [
    { id: "M100", name: "Notice to Proceed", kind: "milestone", edge: "start" },
    { id: "A110", name: "Mobilize", kind: "activity", duration: 960, predecessors: [{ id: "M100", type: "FS" }] },
    { id: "A120", name: "Excavate Wet Well", kind: "activity", duration: 2400, predecessors: [{ id: "A110", type: "FS" }] },
    { id: "M190", name: "Wet Well Excavated", kind: "milestone", edge: "finish", predecessors: [{ id: "A120", type: "FS" }] },
  ],
};

const { schedule, diagnostics } = readSchedule(input);
for (const diagnostic of diagnostics) console.error(diagnostic.code, diagnostic.message);
if (!schedule) process.exit(1);

const dates = calculate(schedule);
for (const diagnostic of dates.diagnostics) console.error(diagnostic.code, diagnostic.message);
if (!dates.calculated) process.exit(1);
console.log(`Finish: ${dates.project.finish}`);
```

Durations here are in work minutes: 960 is 2 days of 8 hours. `readSchedule` returns no `schedule` when the data has an error, such as a link to an activity that doesn't exist, or a loop.

## 5. Write .cpm

`writeProject` turns a `Schedule` into `.cpm` files. Reading them back with `parseProject` gives the same `Schedule`. Computed dates are never written into the text.

```ts
import { parseProject, readProjectFolder, writeProject } from "opencpm";

const { schedule } = parseProject(readProjectFolder("."));
if (!schedule) process.exit(1);
for (const file of writeProject(schedule)) console.log(`${file.path}: ${file.source.split("\n").length} lines`);
```

Each file is `{ path, source }`. Write each `source` to its `path` under the project folder, creating folders such as `calendars/` as needed.

## 6. Import and export P6 XML

`importP6Xml` reads one P6 project from P6 XML text. Pass it `readFileSync("schedule.xml", "utf8")` from `node:fs`. Anything OpenCPM doesn't model yet is counted in `notRead`, never dropped silently, and `summarizeNotRead` groups those counts for a report. A project, WBS or activity name longer than P6 Professional holds is cut to its limit, and `shortenedNames` lists it in full. An Expected Finish that didn't come in is in `expectedFinishesLeftOut`, with its `reason`: `option-off` when P6 wasn't using Expected Finish dates, `complete`, `level-of-effort`, or `as-late-as-possible`. A level of effort can't have a constraint, so any it had in P6 is in `constraintsLeftOut`, with P6's name for it and any date it had. `exportP6Xml` writes P6 XML for P6 to import and calculate.

```ts
import { exportP6Xml, importP6Xml, parseProject, readProjectFolder, summarizeNotRead } from "opencpm";

const { schedule } = parseProject(readProjectFolder("."));
if (!schedule) process.exit(1);

const exported = exportP6Xml(schedule);
for (const diagnostic of exported.diagnostics) console.error(diagnostic.code, diagnostic.message);

const imported = importP6Xml(exported.xml);
for (const diagnostic of imported.diagnostics) console.error(diagnostic.code, diagnostic.message);
if (!imported.read) process.exit(1);
console.log(`Imported ${imported.read.schedule.activities.length} activities`);

const { groups, unnamed } = summarizeNotRead(imported.read.notRead);
for (const { group, fields } of groups) console.log(`Not brought in: ${group.what}, ${fields} fields (${group.issue ?? group.reason})`);
for (const { path, fields } of unnamed) console.log(`Not brought in: ${path}, ${fields} fields`);
```

When `importP6Xml` can't import a file, it returns no `read`, and the diagnostics say why. A problem with its own code gets that code, such as C0902 for a mandatory constraint on anything but a level of effort. Anything else is C0802: a file that's cut off, or one that holds something OpenCPM can't bring in yet, such as a WBS Summary activity. Show the user the message: it names the activity, calendar or code as P6 does, and what's wrong with it. `where.path` is the place in the P6 file, such as `Project.Activity[3].PlannedDuration`, or empty when the problem is the whole file. An error thrown on a file's text is a bug in OpenCPM. Passing something that isn't text throws too. Turn the imported schedule into text with `writeProject`.

### Compare the dates with P6's

A P6 XML file also holds the early and late dates from the last time P6 scheduled the project, and each activity's Remaining and At Completion durations. `compareWithP6` calculates the schedule, compares its dates and durations with those to the minute, and gives each activity one result.

```ts
import { readFileSync } from "node:fs";
import { compareWithP6, importP6Xml } from "opencpm";

const { read, diagnostics } = importP6Xml(readFileSync("schedule.xml", "utf8"));
for (const diagnostic of diagnostics) console.error(diagnostic.code, diagnostic.message);
if (!read) process.exit(1);

const activities = compareWithP6(read);
const matches = activities.filter(({ result }) => result === "matches");
console.log(`${matches.length} of ${activities.length} activities match`);

for (const activity of activities) {
  if (activity.result === "stale") {
    for (const conflict of activity.conflicts) console.log(`${activity.id}: P6's dates don't fit`, conflict);
  }
  if (activity.result === "unexplained") {
    for (const difference of activity.differences) {
      if (difference.date) console.log(`${activity.id}: ${difference.date} is ${difference.p6} in P6, ${difference.opencpm} in OpenCPM`);
      else console.log(`${activity.id}: ${difference.duration} is ${difference.p6 / 60}h in P6, ${difference.opencpm / 60}h in OpenCPM`);
    }
    console.log(`${activity.id}: may have thrown off ${activity.throwsOff.length} more`);
  }
}
```

| `result` | What it means | What comes with it |
| -- | -- | -- |
| `matches` | Every date and duration P6 stored is OpenCPM's. | Nothing |
| `stale` | P6's dates aren't possible with what the file says now. | `conflicts`: each duration, expected finish, relationship, constraint or data date they don't fit |
| `not-compared` | The activity is complete, P6's dates for it are missing or incomplete, it's a level of effort linked to another one, or OpenCPM doesn't calculate it yet. Or an FF or SF needs it to finish later than its Expected Finish, where Primavera Cloud's dates can change each time it schedules the project. | `reason`. When its `kind` is `not-calculated`, look up its `code` in `diagnosticCodes`. The Expected Finish case is `logic-past-expected-finish`. The level of effort is `linked-level-of-effort`: P6 can change its dates each time it schedules the project. |
| `unexplained` | A date or a duration differs, nothing explains it, and the difference starts here. | `differences`, and `throwsOff`: the IDs of the activities it may have thrown off, none when only a duration differs |
| `thrown-off` | A date or a duration differs, and an unexplained activity ahead of it in the logic may be why. For late dates, that activity is behind it. | `differences` |

Each difference names a `date` or a `duration`, never both, with P6's value and OpenCPM's. Durations are in work minutes. So is a date's `workMinutes`: the work time from P6's date to OpenCPM's on the activity's calendar, positive when OpenCPM's is later. It's 0 when there's no work time between them, such as 17:00 and 08:00 the next workday. A `thrown-off` activity can be on no `throwsOff` list, such as when only the project finish moved its late dates.

`atCompletion` is Actual + Remaining, as Primavera Cloud stores it. P6 Professional stores the work time from start to finish, so that matches too. A milestone's durations aren't compared.

A `stale` activity most likely means someone changed the file and didn't schedule the project again. It could also be a bug in OpenCPM, so show the user what doesn't fit. The comparison sets each conflict aside, using P6's duration in place of a changed one, so that one edit doesn't make the activities around it differ. They can be `matches` while `calculate` gives them other dates.

An `unexplained` activity is a clue that OpenCPM has a bug or something in the file isn't right. For either one, have the user schedule the project in P6, export the file again and compare again. If the result is the same, open a GitHub issue.

**A level of effort** is judged last, with every other open activity on P6's dates, so a new duration or constraint on work it's linked to doesn't make it differ. If it still differs, it's `unexplained`, never `stale`. If only the dates of other work made it differ, it's `thrown-off`. It never throws off another activity.

A Primavera Cloud file can have one level of effort date that's `unexplained` with nothing wrong: a late start, in Retained Logic, when it has an SS lag from complete work and the lag runs past the data date. Primavera Cloud counts that lag from the actual start. P6 Professional counts it from the complete work's late start, and so does OpenCPM.

**A leveled schedule.** Leveling delays activities for resources, and OpenCPM doesn't level. Their early dates can be `unexplained`. Ask whether the schedule was leveled before calling it a bug.

`compareWithP6` doesn't promise to catch every file edited without scheduling again. The early and late dates and the At Completion duration come from the last time P6 scheduled the project. Everything else, actual dates included, is what the file says now. An edit that moves no compared date or duration can leave no sign, and some edits don't show up as `stale`:

- **An edit that loosens the schedule**, such as a deleted relationship, a shorter lag, a removed constraint, an earlier data date, or an earlier expected finish on a milestone. P6's dates are still possible, so it shows up as `unexplained`.
- **An expected finish moved to where an FF or SF already held the activity.** P6's finish still fits, so the activity is `unexplained`. If the FF or SF holds it past the new date, it's `not-compared`.
- **A changed calendar**, such as an added holiday. If it changes the work time between an activity's late start and late finish, that activity can be `stale`, with a duration conflict. Others can be `unexplained`.
- **Actual dates entered without scheduling again.** The activity itself is `unexplained` when it's in progress and its At Completion no longer fits, and the ones after it can be `unexplained` too.
- **A relationship added, changed or deleted on a level of effort.** Its dates come from its relationships, so the level of effort is `unexplained`.
- **Work linked to a level of effort marked complete, or given another actual date, without scheduling again.** The file doesn't hold the date P6 used, so the level of effort can be `unexplained`. If the new dates make the level of effort itself complete, it's `not-compared`.
- **A Must Finish By date moved earlier.** Every activity whose late dates it sets is `unexplained`.
- **A data date moved without scheduling again**, when an SS lag from an activity in progress is partly used up and no open activity's early start is the old data date. The successor on that lag can be `unexplained`.

One kind of activity is called `stale` when it isn't: one that hasn't started and has no expected finish, with a remaining duration that differs from its planned duration. The calculation uses the planned one.

If your app reads P6 files its own way, pass an object with a `schedule` and an `activities` Map that gives each Activity ID its `limitations` (an empty list if none) and its `stored` dates. Add its `durations`, an object with `remaining` and `atCompletion` in work minutes, to have those compared too. Anything else throws a `TypeError` that names the problem.

## 7. Use it in a browser

The library is one file with no imports, so a page can load it straight from jsDelivr. Everything works there except `readProjectFolder`, which needs Node: pass `parseProject` the files' text yourself.

```html
<script type="module">
  import { calculate, parseProject } from "https://cdn.jsdelivr.net/npm/opencpm/opencpm.mjs";

  const files = [
    { path: "project.cpm", source: "..." },
    { path: "calendars/5day.cpm", source: "..." },
    { path: "activities.cpm", source: "..." },
  ];
  const { schedule, diagnostics } = parseProject(files);
  console.log(schedule ? calculate(schedule) : diagnostics);
</script>
```

To pin a version, write `https://cdn.jsdelivr.net/npm/opencpm@<version>/opencpm.mjs`.

## 8. Read the version

```ts
import { VERSION } from "opencpm";

console.log(VERSION);
```

`npx opencpm --version` prints the same. Every calculated result records the version that made it, as its `opencpm` field.

## 9. LANGUAGE.md, the changelog and the JSON Schemas

- `node_modules/opencpm/LANGUAGE.md` is the `.cpm` language reference, written for agents that write schedules. Read it from disk; it isn't a module.
- `node_modules/opencpm/CHANGELOG.md` lists what changed in the public API by version. Read it when a call that used to work fails.
- `opencpm/schemas/schedule.schema.json` describes the shape of the data `readSchedule` accepts. JSON Schema counts an emoji as one character and `readSchedule` counts it as two, as P6 does, so a long name full of emoji can pass the schema and still be refused.
- `opencpm/schemas/calculated.schema.json` describes what `calculate` returns and `opencpm schedule` prints.

## 10. Bundling opencpm into your own command

The file runs the `opencpm` command when Node starts it directly, and only then. If you bundle `opencpm` into your own Node command, the bundle becomes the file Node starts, so the `opencpm` command would run inside it. Import `opencpm` unbundled, or have your bundler replace `import.meta.main` with `false` (in esbuild, `define: { "import.meta.main": "false" }`).
