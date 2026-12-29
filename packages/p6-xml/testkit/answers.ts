import { calculatedSchema, scheduleSchema } from "@opencpm/lang";

const [scheduledSchema, completeSchema] = calculatedSchema.shape.activities.element.options;

const scheduledAnswerSchema = scheduledSchema
  .omit({ result: true, drivenBy: true, durations: true })
  .partial({ earlyStart: true, earlyFinish: true, lateStart: true, lateFinish: true })
  .required({ critical: true });

const completeAnswerSchema = completeSchema.omit({ durations: true }).partial({ actualStart: true, actualFinish: true });

const [, , levelOfEffortSchema] = scheduleSchema.shape.activities.element.options;
const [notStartedSchema, startedSchema, finishedSchema] = levelOfEffortSchema.shape.progress.unwrap().options;

const levelOfEffortFields = scheduledSchema
  .pick({ id: true })
  .extend({ result: levelOfEffortSchema.shape.kind, remainingHours: scheduledSchema.shape.durations.shape.remainingHours });
const openLevelOfEffortFields = levelOfEffortFields.extend(
  scheduledSchema.pick({ earlyStart: true, earlyFinish: true, lateStart: true, lateFinish: true, totalFloatHours: true }).shape,
);

const levelOfEffortAnswerSchema = openLevelOfEffortFields
  .extend(notStartedSchema.shape)
  .or(openLevelOfEffortFields.extend(startedSchema.shape))
  .or(levelOfEffortFields.extend(finishedSchema.shape));

const answersSchema = scheduledAnswerSchema
  .or(completeAnswerSchema)
  .or(levelOfEffortAnswerSchema)
  .array()
  .min(1)
  .refine((answers) => new Set(answers.map(({ id }) => id)).size === answers.length, "an activity is answered twice");

export type ScheduledAnswer = ReturnType<typeof scheduledAnswerSchema.parse>;
export type CompleteAnswer = ReturnType<typeof completeAnswerSchema.parse>;
export type LevelOfEffortAnswer = ReturnType<typeof levelOfEffortAnswerSchema.parse>;
export type Answer = ScheduledAnswer | CompleteAnswer | LevelOfEffortAnswer;

type Row = Record<string, unknown>;

const isRecord = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);

const toTheMinute = (date: unknown) => (date === null ? undefined : typeof date === "string" ? date.replace(/:00$/, "") : date);

const actualDatesIn = (row: Row) => ({ actualStart: toTheMinute(row.actualStart), actualFinish: toTheMinute(row.actualFinish) });

const datesAndTotalFloatIn = (row: Row) => ({
  earlyStart: toTheMinute(row.earlyStart),
  earlyFinish: toTheMinute(row.earlyFinish),
  lateStart: toTheMinute(row.lateStart),
  lateFinish: toTheMinute(row.lateFinish),
  totalFloatHours: row.totalFloat,
});

function levelOfEffortFrom(row: Row) {
  const own = { id: row.activityCode, result: "level-of-effort", remainingHours: row.remainingDuration };
  switch (row.activityStatus) {
    case "NOT_STARTED":
      return { ...own, status: "not-started", ...datesAndTotalFloatIn(row) };
    case "IN_PROGRESS":
      return { ...own, status: "in-progress", actualStart: toTheMinute(row.actualStart), ...datesAndTotalFloatIn(row) };
    case "COMPLETED":
      return { ...own, status: "complete", ...actualDatesIn(row) };
    default:
      throw new Error(`Primavera Cloud gave ${row.activityCode} the status ${row.activityStatus}`);
  }
}

function answerFromPrimaveraCloud(row: unknown) {
  if (!isRecord(row)) throw new Error("An activity from Primavera Cloud isn't an object");
  if (row.activityType === "LEVEL_OF_EFFORT") return levelOfEffortFrom(row);
  if (row.activityStatus === "COMPLETED") return { id: row.activityCode, result: "complete", ...actualDatesIn(row) };
  return { id: row.activityCode, ...datesAndTotalFloatIn(row), freeFloatHours: row.freeFloat, critical: row.critical };
}

export function answersFromPrimaveraCloud(activities: unknown): Answer[] {
  if (!Array.isArray(activities)) throw new Error("Primavera Cloud's activities aren't a list");
  return answersSchema.parse(activities.map(answerFromPrimaveraCloud));
}

export const answersFrom = (json: string): Answer[] => answersSchema.parse(JSON.parse(json));

export const answersFile = (answers: readonly Answer[]) => `[\n${answers.map((answer) => `  ${JSON.stringify(answer)}`).join(",\n")}\n]\n`;
