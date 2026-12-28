import type { Activity, ActivityId, ActivityResult, Calculated, LocalDateTime, Schedule } from "@opencpm/lang";
import type { Answer, CompleteAnswer, ScheduledAnswer } from "./answers.ts";

type CheckedValues = Partial<Omit<ScheduledAnswer, "id"> & Omit<CompleteAnswer, "id" | "result">>;
type CheckedField = keyof CheckedValues;
type CheckedValue = LocalDateTime | number | boolean;
type Difference = { id: ActivityId; field: CheckedField; p6: CheckedValue; computed?: CheckedValue };

const FLOAT_TOLERANCE_HOURS = 1 / 120;

const DATE_FIELDS = ["earlyStart", "earlyFinish", "lateStart", "lateFinish"] as const satisfies readonly CheckedField[];
const ANSWER_FIELDS = [...DATE_FIELDS, "totalFloatHours", "freeFloatHours", "critical", "actualStart", "actualFinish"] as const satisfies readonly CheckedField[];

function valuesIn(result: ActivityResult | undefined): CheckedValues {
  switch (result?.result) {
    case "scheduled":
    case "late-only":
    case "complete":
      return result;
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

const datesPrimaveraCloudLeavesBlank = (activity: Activity): readonly (typeof DATE_FIELDS)[number][] =>
  activity.kind !== "milestone" ? [] : activity.edge === "start" ? ["earlyFinish", "lateFinish"] : ["earlyStart", "lateStart"];

export function checkAgainstAnswers(schedule: Schedule, calculated: Calculated, answers: readonly Answer[]): Difference[] {
  const byId = new Map(answers.map((answer) => [answer.id, answer]));
  const answered = schedule.activities.map((activity) => {
    const answer = byId.get(activity.id);
    if (!answer) throw new Error(`Primavera Cloud has no answer for ${activity.id}`);
    byId.delete(activity.id);
    if ("result" in answer) return [activity.id, answer] as const;
    const blank = datesPrimaveraCloudLeavesBlank(activity);
    const missing = DATE_FIELDS.find((field) => answer[field] === undefined && !blank.includes(field));
    if (missing) throw new Error(`Primavera Cloud's answer for ${activity.id} has no ${missing}`);
    return [activity.id, answer] as const;
  });
  if (byId.size > 0) throw new Error(`The schedule doesn't have ${[...byId.keys()].join(", ")}, which Primavera Cloud answered`);
  const results = new Map(calculated.activities.map((result) => [result.id, result]));
  return answered.flatMap(([id, answer]) => differencesIn(id, answer, valuesIn(results.get(id))));
}
