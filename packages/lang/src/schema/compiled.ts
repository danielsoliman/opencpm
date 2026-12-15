import { z } from "zod";
import { diagnosticSchema } from "./diagnostic.ts";
import { activityIdSchema, wbsCodeSchema } from "./ids.ts";
import { RELATIONSHIP_TYPES } from "./keywords.ts";
import { localDateTimeSchema } from "./time.ts";

const workMinutes = z.number().int();

/** The shape of a `Driver`. */
const driverSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("relationship"), predecessor: activityIdSchema, type: z.enum(RELATIONSHIP_TYPES) }),
  z.strictObject({ kind: z.literal("constraint") }),
  z.strictObject({ kind: z.literal("data-date") }),
]);

const activityResultSchema = z.discriminatedUnion("result", [
  z.strictObject({
    id: activityIdSchema,
    result: z.literal("scheduled"),
    earlyStart: localDateTimeSchema,
    earlyFinish: localDateTimeSchema,
    lateStart: localDateTimeSchema,
    lateFinish: localDateTimeSchema,
    totalFloatMinutes: workMinutes,
    freeFloatMinutes: workMinutes,
    critical: z.boolean().optional(),
    drivenBy: z.array(driverSchema),
  }),
  z.strictObject({ id: activityIdSchema, result: z.literal("complete"), actualStart: localDateTimeSchema, actualFinish: localDateTimeSchema }),
  z.strictObject({ id: activityIdSchema, result: z.literal("late-only"), lateStart: localDateTimeSchema, lateFinish: localDateTimeSchema }),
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

/** The shape of the compiled JSON, `Compiled`, published as `schemas/compiled.schema.json`. */
export const compiledSchema = z.strictObject({
  format: z.literal("opencpm-compiled/0"),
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
  criticalPath: z.array(activityIdSchema).optional(),
  diagnostics: z.array(diagnosticSchema),
});

/** What `compile` returns, and what `opencpm compile` prints as JSON. `format` names the shape and `opencpm` the version that made it. When `calculated` is `true`, it holds the project's finish (absent when nothing could be scheduled), one result per activity sorted by ID, a rollup per WBS node, the critical path when the critical setting is a float threshold, and the diagnostics. When `calculated` is `false`, `project.finish` is absent, the critical path is absent or empty, and `diagnostics` says why (see `compile`). Rebuilt from the text, never edited. */
export type Compiled = z.output<typeof compiledSchema>;
/** One activity's result, by `result`: `scheduled` (early and late dates, total and free float in work minutes, whether it's critical, and its drivers), `complete` (actual dates), `late-only` (late dates only, for an `as-late-as-possible` activity) or `not-calculated`. */
export type ActivityResult = Compiled["activities"][number];
/** What sets a scheduled activity's early dates: a predecessor's relationship, its constraint, or the data date. */
export type Driver = z.output<typeof driverSchema>;
/** A WBS node's rollup: the earliest start and latest finish of the activities under it, their late dates, and how many there are. */
export type WbsRollup = Compiled["wbs"][number];
