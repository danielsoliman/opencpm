import type { Activity, ActivityId, ActivityResult, Calculated, Schedule } from "@opencpm/lang";
import type { Answer, CompleteAnswer, LevelOfEffortAnswer, ScheduledAnswer } from "./answers.ts";

type CheckedValues = Partial<Omit<ScheduledAnswer, "id"> & Omit<CompleteAnswer, "id" | "result"> & Pick<LevelOfEffortAnswer, "status" | "remainingHours">>;
type CheckedField = keyof CheckedValues;
type CheckedValue = NonNullable<CheckedValues[CheckedField]>;
export type Difference = { id: ActivityId; field: CheckedField; p6: CheckedValue; computed?: CheckedValue };

const FLOAT_TOLERANCE_HOURS = 1 / 120;

const DATE_FIELDS = ["earlyStart", "earlyFinish", "lateStart", "lateFinish"] as const satisfies readonly CheckedField[];
const ACTUAL_DATE_FIELDS = ["actualStart", "actualFinish"] as const satisfies readonly CheckedField[];
const ANSWER_FIELDS = [...DATE_FIELDS, "totalFloatHours", "freeFloatHours", "critical", "status", ...ACTUAL_DATE_FIELDS, "remainingHours"] as const satisfies readonly CheckedField[];

function valuesIn(result: ActivityResult | undefined): CheckedValues {
  switch (result?.result) {
    case "scheduled":
    case "late-only":
    case "complete":
      return result;
    case "level-of-effort":
      return { ...result, remainingHours: result.durations.remainingHours };
    case "not-calculated":
    case undefined:
      return {};
  }
}

const sameValue = (p6: CheckedValue, computed: CheckedValue | undefined) =>
  typeof p6 === "number" && typeof computed === "number" ? Math.abs(p6 - computed) < FLOAT_TOLERANCE_HOURS : p6 === computed;

function differencesIn(id: ActivityId, p6Values: CheckedValues, ours: CheckedValues): Difference[] {
  return ANSWER_FIELDS.flatMap((field) => {
    const p6 = p6Values[field];
    const computed = ours[field];
    if (p6 === undefined || sameValue(p6, computed)) return [];
    return [{ id, field, p6, ...(computed === undefined ? {} : { computed }) }];
  });
}

type DateField = (typeof DATE_FIELDS | typeof ACTUAL_DATE_FIELDS)[number];

const datesPrimaveraCloudLeavesBlank = (activity: Activity): readonly DateField[] =>
  activity.kind !== "milestone" ? [] : activity.edge === "start" ? ["earlyFinish", "lateFinish", "actualFinish"] : ["earlyStart", "lateStart", "actualStart"];

function missingDate(activity: Activity, answer: Answer): DateField | undefined {
  const blank = datesPrimaveraCloudLeavesBlank(activity);
  const given: Partial<Record<DateField, string>> = answer;
  const needed = !("result" in answer) ? DATE_FIELDS : answer.result === "complete" ? ACTUAL_DATE_FIELDS : [];
  return needed.find((field) => given[field] === undefined && !blank.includes(field));
}

export function checkAgainstAnswers(schedule: Schedule, calculated: Calculated, answers: readonly Answer[]): Difference[] {
  const byId = new Map(answers.map((answer) => [answer.id, answer]));
  const answered = schedule.activities.map((activity) => {
    const answer = byId.get(activity.id);
    if (!answer) throw new Error(`P6 has no answer for ${activity.id}`);
    byId.delete(activity.id);
    const missing = missingDate(activity, answer);
    if (missing) throw new Error(`P6's answer for ${activity.id} has no ${missing}`);
    return [activity.id, answer] as const;
  });
  if (byId.size > 0) throw new Error(`The schedule doesn't have ${[...byId.keys()].join(", ")}, which P6 answered`);
  const results = new Map(calculated.activities.map((result) => [result.id, result]));
  return answered.flatMap(([id, answer]) => differencesIn(id, answer, valuesIn(results.get(id))));
}
