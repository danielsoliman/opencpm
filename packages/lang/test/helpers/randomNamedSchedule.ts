import assert from "node:assert/strict";
import * as fc from "fast-check";
import type { z } from "zod";
import { activityIdSchema, calendarIdSchema, codeTypeSchema, codeValueSchema, projectIdSchema, wbsCodeSchema } from "../../src/schema/ids.ts";
import { CALENDAR_SCOPES, CODE_SCOPES, OUT_OF_SEQUENCE, SS_LAG_FROM, WEEKDAYS } from "../../src/schema/keywords.ts";
import { MAX_LENGTH } from "../../src/schema/limits.ts";
import { readSchedule, readShape } from "../../src/schema/readSchedule.ts";
import type { Schedule, ScheduleInput } from "../../src/schema/schedule.ts";
import { localDateTimeFromMinutes, minutesFromEpoch, type LocalDateTime } from "../../src/schema/time.ts";
import { writeProject } from "../../src/writer/writeProject.ts";
import { CALENDARS, MOST_ACTIVITIES, randomScheduleWithExpectedFinishes } from "./randomSchedule.ts";

type ActivityInput = ScheduleInput["activities"][number];
type WbsInput = NonNullable<ScheduleInput["wbs"]>[number];
type CodeInput = NonNullable<ScheduleInput["codes"]>[number];
type ExceptionInput = NonNullable<ScheduleInput["calendars"][number]["exceptions"]>[number];
type ValueOf<Arbitrary> = Arbitrary extends fc.Arbitrary<infer Value> ? Value : never;

const DEEPEST_WBS = 3;

const CHARACTERS = ["a", "B", "1", " ", "-", "_", ".", '"', "\\", "/", ":", "*", "?", "<", ">", "|", "&", ";", "'", "#", "=", ",", "+", "\n", "\t", "é", "e\u0301", "ß", "施", "🏗"];
const FOLDERS_TOOLS_SKIP = ["node_modules", ".git", ".github", ".scratch", ".DS_Store", "dist", "build", "out", "coverage", "tmp", "vendor", "target", "bin"];
const NAMES_ALIKE_ON_DISK = ["Slab", "SLAB", "Slab-2", "A/B", "A:B", "A-B", "é", "e\u0301", "ß", "ẞ", "ss", "ﬁ", "fi", "σ", "ς"];
const WORDS_CPM_AND_XML_USE = ["project", "calendar", "code", "wbs", "milestone", "preds", "FS", "5d", "2027-03-01", "sort-order", "&amp;", "]]>", "<Name/>"];

const WITH_CONTROL_CHARACTERS = ["a\rb", "a\u0001b"];

const text = (longest: number) =>
  fc.oneof(
    { withCrossShrink: true },
    { weight: 60, arbitrary: fc.string({ unit: fc.constantFrom(...CHARACTERS), maxLength: 6 }) },
    { weight: 1, arbitrary: fc.constantFrom(...WITH_CONTROL_CHARACTERS) },
    { weight: 40, arbitrary: fc.constantFrom(...NAMES_ALIKE_ON_DISK, ...FOLDERS_TOOLS_SKIP, ...WORDS_CPM_AND_XML_USE) },
    { weight: 10, arbitrary: fc.constantFrom(...CHARACTERS).map((character) => character.repeat(longest / character.length)) },
  );

const accepted = (schema: z.ZodType, longest: number) => text(longest).filter((value) => schema.safeParse(value).success);

const maybe = <T>(arbitrary: fc.Arbitrary<T>) => fc.option(arbitrary, { nil: undefined, freq: 2 });
const source = maybe(fc.record({ file: fc.constantFrom("site.cpm", "project.cpm", "calendars/a.cpm", "activities/activities.cpm", "activities/Slab/Slab.cpm"), line: fc.integer({ min: 1, max: 20 }) }));
const sortOrder = maybe(fc.integer());

const shifts = fc.constantFrom(
  [],
  [{ start: "08:00", end: "16:00" }],
  [{ start: "07:00", end: "11:00" }, { start: "11:30", end: "15:30" }],
  [{ start: "00:00", end: "04:00" }, { start: "20:00", end: "24:00" }],
  [{ start: "00:00", end: "24:00" }],
);
const week = fc.record(Object.fromEntries(WEEKDAYS.map((day) => [day, shifts]))).filter((days) => Object.values(days).some((periods) => periods.length > 0));
const exceptionDay = fc.integer({ min: 1, max: 28 }).map((day) => `2027-03-${String(day).padStart(2, "0")}`);
const exception = fc
  .record({ date: exceptionDay, name: maybe(text(40)), periods: shifts })
  .map(({ periods: [first, ...rest], ...day }): ExceptionInput => (first === undefined ? { ...day, kind: "holiday" } : { ...day, kind: "work", periods: [first, ...rest] }));

const calendar = fc.record({
  id: accepted(calendarIdSchema, MAX_LENGTH.identifier),
  name: text(MAX_LENGTH.calendarName),
  scope: fc.constantFrom(...CALENDAR_SCOPES),
  hoursPerDay: fc.integer({ min: 2, max: 48 }).map((halves) => halves / 2),
  week,
  exceptions: fc.uniqueArray(exception, { maxLength: 3, selector: ({ date }) => date }),
  source,
});

const codeValue = fc.record({ value: accepted(codeValueSchema, MAX_LENGTH.codeValue), description: text(MAX_LENGTH.codeDescription), sortOrder, color: maybe(fc.constantFrom("00ff00", "9999FF")) });
const code = fc.record({
  name: accepted(codeTypeSchema, MAX_LENGTH.codeType),
  scope: fc.constantFrom(...CODE_SCOPES),
  secure: fc.boolean(),
  sortOrder,
  maxLength: maybe(fc.constant(MAX_LENGTH.codeValue)),
  values: fc.uniqueArray(codeValue, { maxLength: 4, selector: ({ value }) => value }),
  source,
});

const wbsPick = fc.record({ under: fc.nat(), code: accepted(wbsCodeSchema, MAX_LENGTH.wbsCode), name: text(MAX_LENGTH.wbsName), sortOrder, source });

const activityDetails = fc.record({
  id: accepted(activityIdSchema, MAX_LENGTH.identifier),
  name: text(MAX_LENGTH.activityName),
  wbs: fc.nat(),
  codes: fc.array(fc.record({ type: fc.nat(), value: fc.nat() }), { maxLength: 3 }),
  minutes: fc.nat({ max: 29 }),
  source,
});

const projectDetails = fc.record({
  name: text(MAX_LENGTH.projectName),
  id: accepted(projectIdSchema, MAX_LENGTH.identifier),
  wbsSeparator: fc.constantFrom(".", "-", "/", "\\", "#", "é"),
  source,
});
const optionDetails = fc.record({
  outOfSequence: fc.constantFrom(...OUT_OF_SEQUENCE),
  ssLagFrom: fc.constantFrom(...SS_LAG_FROM),
  critical: fc.oneof(fc.record({ kind: fc.constant("float-at-most" as const), threshold: fc.nat({ max: 5000 }) }), fc.constant({ kind: "longest-path" as const })),
});

function allNumberedOrNone<T extends { sortOrder?: number | undefined }>(siblings: readonly T[]): T[] {
  const numbered = siblings[0]?.sortOrder !== undefined;
  return siblings.map((sibling) => ({ ...sibling, sortOrder: numbered ? (sibling.sortOrder ?? 0) : undefined }));
}

const key = (path: readonly string[]) => JSON.stringify(path);

function wbsFrom(picks: readonly ValueOf<typeof wbsPick>[], separator: string): WbsInput[] {
  const siblings = new Map<string, WbsInput[]>();
  const paths: string[][] = [[]];
  for (const { under, code, ...node } of picks) {
    const parents = paths.filter((path) => path.length < DEEPEST_WBS);
    const parent = parents[under % parents.length]!;
    const path = [...parent, code];
    if (code.includes(".") || code.includes(separator) || paths.some((taken) => key(taken) === key(path))) continue;
    paths.push(path);
    siblings.set(key(parent), [...(siblings.get(key(parent)) ?? []), { ...node, path }]);
  }
  return [...siblings.values()].flatMap(allNumberedOrNone);
}

function codesOn(picks: ValueOf<typeof activityDetails>["codes"], codes: readonly CodeInput[]) {
  const chosen = picks.flatMap(({ type, value }) => {
    const code = codes[type % codes.length];
    const from = code?.values ?? [];
    return code && from.length > 0 ? [{ type: code.name, value: from[value % from.length]!.value }] : [];
  });
  return [...new Map(chosen.map((code) => [code.type, code])).values()];
}

const later = (moment: LocalDateTime, minutes: number) => localDateTimeFromMinutes(minutesFromEpoch(moment) + minutes);

type Activity = Schedule["activities"][number];

function withOddProgress(progress: Extract<Activity, { kind: "activity" }>["progress"], minutes: number) {
  if (progress.status !== "in-progress") return progress;
  const { status, remaining, expectedFinish } = progress;
  const actualStart = later(progress.actualStart, minutes);
  return expectedFinish === undefined ? { status, actualStart, remaining: remaining + minutes } : { status, actualStart, expectedFinish: later(expectedFinish, minutes) };
}

function withOddMinutes(activity: Activity, minutes: number): ActivityInput {
  if (activity.kind === "level-of-effort") return activity;
  const { constraint } = activity;
  const moved = { ...activity, ...(constraint && "at" in constraint && { constraint: { ...constraint, at: later(constraint.at, minutes) } }) };
  if (moved.kind !== "activity") return moved;
  return {
    ...moved,
    duration: moved.duration + minutes,
    predecessors: moved.predecessors.map((predecessor) => ({ ...predecessor, lag: predecessor.lag - minutes })),
    progress: withOddProgress(moved.progress, minutes),
  };
}

export const randomNamedSchedule: fc.Arbitrary<Schedule> = fc
  .record({
    schedule: randomScheduleWithExpectedFinishes,
    project: projectDetails,
    options: optionDetails,
    calendars: fc.uniqueArray(calendar, { minLength: CALENDARS.length, maxLength: CALENDARS.length, selector: ({ id }) => id }),
    codes: fc.uniqueArray(code, { maxLength: 3, selector: ({ name }) => name }).map((codes) => allNumberedOrNone(codes).map((type) => ({ ...type, values: allNumberedOrNone(type.values) }))),
    wbs: fc.array(wbsPick, { maxLength: 6 }),
    activities: fc.uniqueArray(activityDetails, { minLength: MOST_ACTIVITIES, maxLength: MOST_ACTIVITIES, selector: ({ id }) => id }),
  })
  .map(({ schedule, project, options, calendars, codes, wbs: picks, activities }) => {
    const calendarFor = new Map(CALENDARS.map(({ id }, i) => [id, calendars[i]!]));
    const calendarId = (id: string) => calendarFor.get(id)!.id;
    const idFor = new Map<string, string>(schedule.activities.map(({ id }, i) => [id, activities[i]!.id]));
    const calendarsUsed = new Set([schedule.project.calendar, ...schedule.activities.flatMap(({ calendar }) => calendar ?? [])].map(calendarId));
    const wbs = wbsFrom(picks, project.wbsSeparator);
    const paths = [[], ...wbs.map(({ path }) => path)];
    const input: ScheduleInput = {
      project: { ...schedule.project, ...project, calendar: calendarId(schedule.project.calendar), options: { ...schedule.project.options, ...options } },
      calendars: calendars.filter(({ id }) => calendarsUsed.has(id)),
      codes,
      wbs,
      activities: schedule.activities.map((activity, i) => {
        const { id, name, source, minutes, ...details } = activities[i]!;
        const odd = withOddMinutes(activity, minutes);
        return {
          ...odd,
          id,
          name,
          source,
          calendar: activity.calendar && calendarId(activity.calendar),
          wbs: paths[details.wbs % paths.length]!,
          codes: codesOn(details.codes, codes),
          predecessors: (odd.predecessors ?? []).map((predecessor) => ({ ...predecessor, id: idFor.get(predecessor.id)! })),
        };
      }),
    };
    const read = readSchedule(asJson(input));
    assert.deepEqual(read.diagnostics, []);
    assert.ok(read.schedule);
    return read.schedule;
  });

type Json = string | number | boolean | null | Json[] | { [name: string]: Json };
type Slot = { field: string; value: Json; drop: () => void; repeat: () => void; put: (value: Json) => void };

const asJson = (data: unknown): Json => JSON.parse(JSON.stringify(data));

function slotsIn(data: Json, field = ""): Slot[] {
  if (Array.isArray(data)) {
    return data.flatMap((value, i) => [
      { field, value, drop: () => data.splice(i, 1), repeat: () => data.splice(i, 0, asJson(value)), put: (other: Json) => (data[i] = other) },
      ...slotsIn(value, field),
    ]);
  }
  if (data === null || typeof data !== "object") return [];
  return Object.entries(data).flatMap(([name, value]) => [
    { field: name, value, drop: () => delete data[name], repeat: () => {}, put: (other: Json) => (data[name] = other) },
    ...slotsIn(value, name),
  ]);
}

const edit = fc.record({ kind: fc.constantFrom("drop", "repeat", "copy"), field: fc.nat({ max: 60 }), at: fc.nat({ max: 60 }), from: fc.nat({ max: 60 }) });

function edited(schedule: Schedule, { kind, field, at, from }: ValueOf<typeof edit>): Json {
  const data = asJson(schedule);
  const slots = slotsIn(data);
  const fields = [...new Set(slots.map((slot) => slot.field))];
  const alike = slots.filter((slot) => slot.field === fields[field % fields.length]);
  const slot = alike[at % alike.length]!;
  if (kind === "drop") slot.drop();
  else if (kind === "repeat") slot.repeat();
  else slot.put(asJson(alike[from % alike.length]!.value));
  return data;
}

export const randomScheduleMaybeBroken: fc.Arbitrary<Schedule> = fc
  .tuple(randomNamedSchedule, edit)
  .map(([schedule, edit]) => readShape(edited(schedule, edit)).schedule)
  .filter((schedule) => schedule !== undefined);

export const checkEvery = (schedules: fc.Arbitrary<Schedule>, numRuns: number, check: (schedule: Schedule) => void): Promise<void> =>
  fc.assert(
    fc.property(schedules, (schedule) => check(schedule)),
    { numRuns },
  );

export const textOf = (schedule: Schedule) =>
  writeProject(schedule)
    .map(({ path, source }) => `${path}\n${source}`)
    .join("\n");
