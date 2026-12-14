import { z } from "zod";
import { activityIdSchema, calendarIdSchema, codeTypeSchema, projectIdSchema, wbsCodeSchema } from "./ids.ts";
import {
  CALENDAR_SCOPES,
  DATED_CONSTRAINT_KINDS,
  LAG_CALENDARS,
  MILESTONE_EDGES,
  OUT_OF_SEQUENCE,
  RELATIONSHIP_TYPES,
  SS_LAG_FROM,
  TOTAL_FLOAT,
} from "./keywords.ts";
import { MAX_LENGTH } from "./limits.ts";
import { localDateSchema, localDateTimeSchema, periodEndSchema, periodStartSchema } from "./time.ts";
import { durationMinutesSchema, lagMinutesSchema } from "./workTime.ts";

export const DEFAULTS = {
  calendarScope: "project",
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

const calendarSchema = z.strictObject({
  id: calendarIdSchema,
  name: z.string().max(MAX_LENGTH.calendarName),
  scope: z.enum(CALENDAR_SCOPES).default(DEFAULTS.calendarScope),
  hoursPerDay: z.number().min(0.5).max(24).multipleOf(0.5),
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

const projectSchema = z.strictObject({
  name: z.string().max(MAX_LENGTH.projectName),
  id: projectIdSchema,
  start: localDateTimeSchema,
  dataDate: localDateTimeSchema,
  calendar: calendarIdSchema,
  finishBy: localDateTimeSchema.optional(),
  options: optionsSchema,
  wbsSeparator: z
    .string()
    .regex(/^[^A-Za-z0-9\s"]$/)
    .prefault(DEFAULTS.wbsSeparator),
  source: sourceSchema.optional(),
});

const wbsNodeSchema = z.strictObject({
  path: wbsPathSchema.min(1),
  name: z.string().max(MAX_LENGTH.wbsName),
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

const codeSchema = z.strictObject({ type: codeTypeSchema, value: z.string() });

const common = {
  id: activityIdSchema,
  name: z.string().max(MAX_LENGTH.activityName),
  wbs: wbsPathSchema.default(() => []),
  calendar: calendarIdSchema.optional(),
  constraint: constraintSchema.optional(),
  predecessors: z.array(predecessorSchema).default(() => []),
  codes: z.array(codeSchema).default(() => []),
  source: sourceSchema.optional(),
};

const notStarted = z.strictObject({ status: z.literal("not-started") });
const started = z.strictObject({ status: z.literal("in-progress"), actualStart: localDateTimeSchema });
const inProgress = z.strictObject({
  status: z.literal("in-progress"),
  actualStart: localDateTimeSchema,
  remaining: durationMinutesSchema,
});
const complete = z.strictObject({
  status: z.literal("complete"),
  actualStart: localDateTimeSchema,
  actualFinish: localDateTimeSchema,
});
const milestoneDone = z.strictObject({ status: z.literal("complete"), at: localDateTimeSchema });

const notYetStarted = () => ({ status: "not-started" as const });

const activitySchema = z.discriminatedUnion("kind", [
  z.strictObject({
    ...common,
    kind: z.literal("activity"),
    duration: durationMinutesSchema,
    progress: z.discriminatedUnion("status", [notStarted, inProgress, complete]).default(notYetStarted),
  }),
  z.strictObject({
    ...common,
    kind: z.literal("milestone"),
    edge: z.enum(MILESTONE_EDGES),
    progress: z.discriminatedUnion("status", [notStarted, milestoneDone]).default(notYetStarted),
  }),
  z.strictObject({
    ...common,
    kind: z.literal("level-of-effort"),
    progress: z.discriminatedUnion("status", [notStarted, started, complete]).default(notYetStarted),
  }),
]);

export const scheduleSchema = z.strictObject({
  project: projectSchema,
  calendars: z.array(calendarSchema),
  wbs: z.array(wbsNodeSchema).default(() => []),
  activities: z.array(activitySchema),
});

export type Schedule = z.output<typeof scheduleSchema>;
export type ScheduleInput = z.input<typeof scheduleSchema>;
export type Project = Schedule["project"];
export type Options = Project["options"];
export type Calendar = Schedule["calendars"][number];
export type Period = Calendar["week"]["mon"][number];
export type CalendarException = Calendar["exceptions"][number];
export type WbsNode = Schedule["wbs"][number];
export type Activity = Schedule["activities"][number];
export type Constraint = NonNullable<Activity["constraint"]>;
export type Predecessor = Activity["predecessors"][number];
export type Source = NonNullable<Activity["source"]>;
