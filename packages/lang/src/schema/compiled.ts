import { z } from "zod";
import { diagnosticSchema } from "./diagnostic.ts";
import { activityIdSchema, wbsCodeSchema } from "./ids.ts";
import { RELATIONSHIP_TYPES } from "./keywords.ts";
import { localDateTimeSchema } from "./time.ts";

const workMinutes = z.number().int();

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

export type Compiled = z.output<typeof compiledSchema>;
export type ActivityResult = Compiled["activities"][number];
export type Driver = z.output<typeof driverSchema>;
export type WbsRollup = Compiled["wbs"][number];
