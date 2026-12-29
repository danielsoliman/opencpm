import { z } from "zod";
import { activityIdSchema, calendarIdSchema, codeTypeSchema, codeValueSchema, projectIdSchema, wbsCodeSchema } from "./ids.ts";
import {
  CALENDAR_SCOPES,
  CODE_SCOPES,
  DATED_CONSTRAINT_KINDS,
  LAG_CALENDARS,
  MILESTONE_EDGES,
  OUT_OF_SEQUENCE,
  RELATIONSHIP_TYPES,
  SS_LAG_FROM,
  TOTAL_FLOAT,
} from "./keywords.ts";
import { hoursPerDaySchema, MAX_LENGTH, textUpTo } from "./limits.ts";
import { localDateSchema, localDateTimeSchema, periodEndSchema, periodStartSchema } from "./time.ts";
import { durationMinutesSchema, lagMinutesSchema } from "./workTime.ts";

export const DEFAULTS = {
  calendarScope: "project",
  codeScope: "project",
  lagCalendar: "successor",
  ssLagFrom: "early-start",
  totalFloat: "finish",
  critical: { kind: "float-at-most", threshold: 0 },
  openEndsCritical: false,
  wbsSeparator: ".",
  lag: 0,
} as const;

const sourceSchema = z.strictObject({ file: z.string(), line: z.number().int().positive() });

const wbsPathSchema = z.array(wbsCodeSchema);

export const sortOrderSchema = z.number().int();

const periodSchema = z.strictObject({ start: periodStartSchema, end: periodEndSchema });
const dayPeriods = z.array(periodSchema).default(() => []);

const exceptionSchema = z.discriminatedUnion("kind", [
  z.strictObject({ date: localDateSchema, kind: z.literal("holiday"), name: z.string().optional() }),
  z.strictObject({
    date: localDateSchema,
    kind: z.literal("work"),
    periods: z.array(periodSchema).nonempty(),
    name: z.string().optional(),
  }),
]);

export const calendarNameSchema = textUpTo(MAX_LENGTH.calendarName);

const calendarSchema = z.strictObject({
  id: calendarIdSchema,
  name: calendarNameSchema,
  scope: z.enum(CALENDAR_SCOPES).default(DEFAULTS.calendarScope),
  hoursPerDay: hoursPerDaySchema,
  week: z.strictObject({
    mon: dayPeriods,
    tue: dayPeriods,
    wed: dayPeriods,
    thu: dayPeriods,
    fri: dayPeriods,
    sat: dayPeriods,
    sun: dayPeriods,
  }),
  exceptions: z.array(exceptionSchema).default(() => []),
  source: sourceSchema.optional(),
});

const optionsSchema = z.strictObject({
  outOfSequence: z.enum(OUT_OF_SEQUENCE),
  lagCalendar: z.enum(LAG_CALENDARS).default(DEFAULTS.lagCalendar),
  ssLagFrom: z.enum(SS_LAG_FROM).default(DEFAULTS.ssLagFrom),
  totalFloat: z.enum(TOTAL_FLOAT).default(DEFAULTS.totalFloat),
  critical: z
    .discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("float-at-most"), threshold: durationMinutesSchema }),
      z.strictObject({ kind: z.literal("longest-path") }),
    ])
    .prefault(DEFAULTS.critical),
  openEndsCritical: z.boolean().default(DEFAULTS.openEndsCritical),
});

export const wbsSeparatorSchema = z.string().regex(/^[^A-Za-z0-9\s"]$/);

const projectSchema = z.strictObject({
  name: textUpTo(MAX_LENGTH.projectName),
  id: projectIdSchema,
  start: localDateTimeSchema,
  dataDate: localDateTimeSchema,
  calendar: calendarIdSchema,
  finishBy: localDateTimeSchema.optional(),
  options: optionsSchema,
  wbsSeparator: wbsSeparatorSchema.prefault(DEFAULTS.wbsSeparator),
  source: sourceSchema.optional(),
});

export const colorSchema = z.string().regex(/^[0-9A-Fa-f]{6}$/);

export const codeDescriptionSchema = textUpTo(MAX_LENGTH.codeDescription);

const codeValueEntrySchema = z.strictObject({
  value: codeValueSchema,
  description: codeDescriptionSchema.default(""),
  sortOrder: sortOrderSchema.optional(),
  color: colorSchema.optional(),
  source: sourceSchema.optional(),
});

export const codeMaxLengthSchema = z.number().int().min(1).max(MAX_LENGTH.codeValue);

const codeDefinitionSchema = z.strictObject({
  name: codeTypeSchema,
  scope: z.enum(CODE_SCOPES).default(DEFAULTS.codeScope),
  maxLength: codeMaxLengthSchema.optional(),
  secure: z.boolean().default(false),
  sortOrder: sortOrderSchema.optional(),
  values: z.array(codeValueEntrySchema).default(() => []),
  source: sourceSchema.optional(),
});

const wbsNodeSchema = z.strictObject({
  path: wbsPathSchema.min(1),
  name: textUpTo(MAX_LENGTH.wbsName),
  sortOrder: sortOrderSchema.optional(),
  source: sourceSchema.optional(),
});

const constraintSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.enum(DATED_CONSTRAINT_KINDS), at: localDateTimeSchema }),
  z.strictObject({ kind: z.literal("as-late-as-possible") }),
]);

const predecessorSchema = z.strictObject({
  id: activityIdSchema,
  type: z.enum(RELATIONSHIP_TYPES),
  lag: lagMinutesSchema.prefault(DEFAULTS.lag),
});

const codeSchema = z.strictObject({ type: codeTypeSchema, value: codeValueSchema });

const common = {
  id: activityIdSchema,
  name: textUpTo(MAX_LENGTH.activityName),
  wbs: wbsPathSchema.default(() => []),
  calendar: calendarIdSchema.optional(),
  constraint: constraintSchema.optional(),
  predecessors: z.array(predecessorSchema).default(() => []),
  codes: z.array(codeSchema).default(() => []),
  source: sourceSchema.optional(),
};

const notStarted = z.strictObject({ status: z.literal("not-started") });
const notStartedToDate = notStarted.extend({ expectedFinish: localDateTimeSchema.optional() });
const started = z.strictObject({ status: z.literal("in-progress"), actualStart: localDateTimeSchema });
const onlyOneOfTheTwo = z.never({ error: "An activity in progress has a remaining duration or an expected finish, not both" }).optional();
const inProgress = started.extend({ remaining: durationMinutesSchema, expectedFinish: onlyOneOfTheTwo });
const inProgressToDate = started.extend({ expectedFinish: localDateTimeSchema, remaining: onlyOneOfTheTwo });
const noConstraint = z.never({ error: "A level of effort can't have a constraint: its dates come from its relationships" }).optional();
const complete = z.strictObject({
  status: z.literal("complete"),
  actualStart: localDateTimeSchema,
  actualFinish: localDateTimeSchema,
});
const milestoneDone = z.strictObject({ status: z.literal("complete"), at: localDateTimeSchema });

const notYetStarted = () => ({ status: "not-started" as const });

type Constrained = { constraint?: z.output<typeof constraintSchema> | undefined; progress: object };
const expectedFinishCounts = ({ constraint, progress }: Constrained) => constraint?.kind !== "as-late-as-possible" || !("expectedFinish" in progress) || progress.expectedFinish === undefined;
const EXPECTED_FINISH_IGNORED = { path: ["progress", "expectedFinish"], error: "An as-late-as-possible activity can't have an expected finish: P6 ignores it" };

const activitySchema = z.discriminatedUnion("kind", [
  z
    .strictObject({
      ...common,
      kind: z.literal("activity"),
      duration: durationMinutesSchema,
      progress: z.union([z.discriminatedUnion("status", [notStartedToDate, inProgress, complete]), inProgressToDate]).default(notYetStarted),
    })
    .refine(expectedFinishCounts, EXPECTED_FINISH_IGNORED),
  z
    .strictObject({
      ...common,
      kind: z.literal("milestone"),
      edge: z.enum(MILESTONE_EDGES),
      progress: z.discriminatedUnion("status", [notStartedToDate, milestoneDone]).default(notYetStarted),
    })
    .refine(expectedFinishCounts, EXPECTED_FINISH_IGNORED),
  z.strictObject({
    ...common,
    kind: z.literal("level-of-effort"),
    constraint: noConstraint,
    progress: z.discriminatedUnion("status", [notStarted, started, complete]).default(notYetStarted),
  }),
]);

/** The shape of a `Schedule`. `readSchedule` checks data against it. */
export const scheduleSchema = z.strictObject({
  project: projectSchema,
  calendars: z.array(calendarSchema),
  codes: z.array(codeDefinitionSchema).default(() => []),
  wbs: z.array(wbsNodeSchema).default(() => []),
  activities: z.array(activitySchema),
});

/** A whole schedule: the project, its calendars, its activity codes, its WBS and its activities, as authored. Holds nothing computed; `calculate` computes from it. */
export type Schedule = z.output<typeof scheduleSchema>;
/** What `readSchedule` accepts: a `Schedule` in which fields with a default may be left out. */
export type ScheduleInput = z.input<typeof scheduleSchema>;
/** The project: its name and ID, start, data date, optional finish-by date, default calendar and scheduling options. */
export type Project = Schedule["project"];
export type Options = Project["options"];
/** A work calendar: its ID, name, `hoursPerDay`, the work periods of each weekday, and its holidays and worked exceptions. `scope` is `global` or `project`, as in P6. */
export type Calendar = Schedule["calendars"][number];
export type Period = Calendar["week"]["mon"][number];
export type CalendarException = Calendar["exceptions"][number];
export type CodeDefinition = Schedule["codes"][number];
export type CodeValueEntry = CodeDefinition["values"][number];
/** A named node of the WBS, by its path of codes from the top, with its sort order when it has one. */
export type WbsNode = Schedule["wbs"][number];
/** An activity, by `kind`: `activity` (P6's Task Dependent), `milestone` (start or finish, no duration) or `level-of-effort`. Carries its predecessors, at most one constraint, its calendar when not the project's, and its progress. An `activity` in progress has a `remaining` duration or an `expectedFinish`, the date the field says it will finish, never both. An `activity` or `milestone` that hasn't started can have an `expectedFinish`. One that's `as-late-as-possible` can't have an `expectedFinish`, because P6 ignores it. A `level-of-effort` can't have a constraint: its dates come from its relationships. */
export type Activity = Schedule["activities"][number];
/** An activity's constraint, by P6's name spelled out, such as `start-on-or-after`, with its date when it takes one. */
export type Constraint = NonNullable<Activity["constraint"]>;
/** A link from a predecessor: its Activity ID, the relationship (`FS`, `SS`, `FF` or `SF`) and a lag. */
export type Predecessor = Activity["predecessors"][number];
export type Source = NonNullable<Activity["source"]>;
