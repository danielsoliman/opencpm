import { calculatedSchema } from "@opencpm/lang";

const [scheduledSchema, completeSchema] = calculatedSchema.shape.activities.element.options;

const scheduledAnswerSchema = scheduledSchema
  .omit({ result: true, drivenBy: true, durations: true })
  .partial({ earlyStart: true, earlyFinish: true, lateStart: true, lateFinish: true })
  .required({ critical: true });

const completeAnswerSchema = completeSchema.omit({ durations: true });

const answersSchema = scheduledAnswerSchema
  .or(completeAnswerSchema)
  .array()
  .min(1)
  .refine((answers) => new Set(answers.map(({ id }) => id)).size === answers.length, "an activity is answered twice");

export type ScheduledAnswer = ReturnType<typeof scheduledAnswerSchema.parse>;
export type CompleteAnswer = ReturnType<typeof completeAnswerSchema.parse>;
export type Answer = ScheduledAnswer | CompleteAnswer;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const toTheMinute = (date: unknown) => (date === null ? undefined : typeof date === "string" ? date.replace(/:00$/, "") : date);

function answerFromPrimaveraCloud(row: unknown) {
  if (!isRecord(row)) throw new Error("An activity from Primavera Cloud isn't an object");
  if (row.activityStatus === "COMPLETED") {
    return { id: row.activityCode, result: "complete", actualStart: toTheMinute(row.actualStart), actualFinish: toTheMinute(row.actualFinish) };
  }
  return {
    id: row.activityCode,
    earlyStart: toTheMinute(row.earlyStart),
    earlyFinish: toTheMinute(row.earlyFinish),
    lateStart: toTheMinute(row.lateStart),
    lateFinish: toTheMinute(row.lateFinish),
    totalFloatHours: row.totalFloat,
    freeFloatHours: row.freeFloat,
    critical: row.critical,
  };
}

export function answersFromPrimaveraCloud(activities: unknown): Answer[] {
  if (!Array.isArray(activities)) throw new Error("Primavera Cloud's activities aren't a list");
  return answersSchema.parse(activities.map(answerFromPrimaveraCloud));
}

export const answersFrom = (json: string): Answer[] => answersSchema.parse(JSON.parse(json));

export const answersFile = (answers: readonly Answer[]) => `[\n${answers.map((answer) => `  ${JSON.stringify(answer)}`).join(",\n")}\n]\n`;
