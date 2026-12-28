import { z } from "zod";
import { diagnosticSchema } from "./diagnostic.ts";
import { activityIdSchema, codeTypeSchema, codeValueSchema, wbsCodeSchema } from "./ids.ts";
import { RELATIONSHIP_TYPES } from "./keywords.ts";
import { colorSchema } from "./schedule.ts";
import { localDateTimeSchema } from "./time.ts";

/** The shape of a `Driver`. */
const driverSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("relationship"), predecessor: activityIdSchema, type: z.enum(RELATIONSHIP_TYPES) }),
  z.strictObject({ kind: z.literal("constraint") }),
  z.strictObject({ kind: z.literal("expected-finish") }),
  z.strictObject({ kind: z.literal("data-date") }),
]);

const workHoursSchema = z.number().nonnegative();

/** The shape of a `Durations`. */
const durationsSchema = z.strictObject({
  plannedHours: workHoursSchema,
  remainingHours: workHoursSchema,
  actualHours: workHoursSchema,
  atCompletionHours: workHoursSchema,
  durationPercentComplete: z.number().min(0).max(100),
});

const activityResultSchema = z.discriminatedUnion("result", [
  z.strictObject({
    id: activityIdSchema,
    result: z.literal("scheduled"),
    earlyStart: localDateTimeSchema,
    earlyFinish: localDateTimeSchema,
    lateStart: localDateTimeSchema,
    lateFinish: localDateTimeSchema,
    totalFloatHours: z.number(),
    freeFloatHours: z.number(),
    critical: z.boolean().optional(),
    durations: durationsSchema,
    drivenBy: z.array(driverSchema),
  }),
  z.strictObject({
    id: activityIdSchema,
    result: z.literal("complete"),
    actualStart: localDateTimeSchema,
    actualFinish: localDateTimeSchema,
    durations: durationsSchema.optional(),
  }),
  z.strictObject({
    id: activityIdSchema,
    result: z.literal("late-only"),
    lateStart: localDateTimeSchema,
    lateFinish: localDateTimeSchema,
    durations: durationsSchema,
  }),
  z.strictObject({ id: activityIdSchema, result: z.literal("not-calculated") }),
]);

const wbsRollupSchema = z.strictObject({
  path: z.array(wbsCodeSchema).min(1),
  start: localDateTimeSchema.optional(),
  finish: localDateTimeSchema.optional(),
  lateStart: localDateTimeSchema.optional(),
  lateFinish: localDateTimeSchema.optional(),
  activities: z.number().int().nonnegative(),
});

const calculatedCodeSchema = z.strictObject({
  name: codeTypeSchema,
  values: z.array(z.strictObject({ value: codeValueSchema, description: z.string(), color: colorSchema.optional() })),
});

/** The shape of the calculated JSON, `Calculated`, published as `schemas/calculated.schema.json`. */
export const calculatedSchema = z.strictObject({
  format: z.literal("opencpm-calculated/0"),
  opencpm: z.string().regex(/^\d+\.\d+\.\d+$/),
  calculated: z.boolean(),
  project: z.strictObject({
    name: z.string(),
    dataDate: localDateTimeSchema,
    finishBy: localDateTimeSchema.optional(),
    finish: localDateTimeSchema.optional(),
  }),
  activities: z.array(activityResultSchema),
  wbs: z.array(wbsRollupSchema),
  codes: z.array(calculatedCodeSchema),
  criticalPath: z.array(activityIdSchema).optional(),
  diagnostics: z.array(diagnosticSchema),
});

/** What `calculate` returns, and what `opencpm schedule` prints as JSON. `format` names the shape and `opencpm` the version that made it. When `calculated` is `true`, it holds the project's finish (absent when nothing could be scheduled), one result per activity sorted by ID, a rollup per WBS node in display order, the activity codes with their values, descriptions and colors in display order, the critical path when the critical setting is a float threshold, and the diagnostics. When `calculated` is `false`, `project.finish` is absent, the critical path is absent or empty, and `diagnostics` says why (see `calculate`). Rebuilt from the text, never edited. */
export type Calculated = z.output<typeof calculatedSchema>;
/** One activity's result, by `result`: `scheduled` (early and late dates, total and free float in work hours, the same size on every calendar, whether it's critical, its durations and its drivers), `complete` (actual dates and durations), `late-only` (late dates and durations, for an `as-late-as-possible` activity) or `not-calculated`. A complete level of effort has no `durations`. */
export type ActivityResult = Calculated["activities"][number];
/** An activity's durations, in work hours on its calendar. Actual runs from the actual start to the data date, or to the actual finish once complete, and At Completion is Actual plus Remaining. With an expected finish, Remaining is the work time from the earliest start its logic allows to that date. Before the activity starts, Planned is the same as Remaining. `durationPercentComplete` is how much of Planned is no longer remaining, from 0 to 100, rounded to two decimals. A milestone's durations are 0. */
export type Durations = z.output<typeof durationsSchema>;
/** What sets a scheduled activity's early dates: a predecessor's relationship, its constraint, its expected finish, or the data date. */
export type Driver = z.output<typeof driverSchema>;
/** A WBS node's rollup: the earliest start and latest finish of the activities under it, their late dates, and how many there are. Rollups come in display order: depth first, siblings by sort order, or by code when they have none. */
export type WbsRollup = Calculated["wbs"][number];
