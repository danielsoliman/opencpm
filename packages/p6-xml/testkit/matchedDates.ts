import comparison from "../fixtures/comparison.json" with { type: "json" };

type ScheduleName = keyof typeof comparison;

const MADE_UP: readonly ScheduleName[] = ["clinic-from-p6", "p14", "p15", "p16", "p17", "p18"];

export const LEFT_OUT = "p11" satisfies ScheduleName;

const isScheduleName = (name: string): name is ScheduleName => name in comparison;

export const REAL_EXPORTS = Object.keys(comparison)
  .filter(isScheduleName)
  .filter((name) => !MADE_UP.includes(name));

export const TALLIED = REAL_EXPORTS.filter((name) => name !== LEFT_OUT);

const matched = (date: keyof (typeof comparison)[ScheduleName]["matchedDates"]) => TALLIED.reduce((sum, name) => sum + comparison[name].matchedDates[date], 0);

export const MATCHED_DATES = {
  earlyStart: matched("earlyStart"),
  earlyFinish: matched("earlyFinish"),
  lateStart: matched("lateStart"),
  lateFinish: matched("lateFinish"),
};

export const STALE_ACTIVITIES = TALLIED.reduce((sum, name) => sum + comparison[name].stale.length, 0);

export const TOTAL_MATCHED = Object.values(MATCHED_DATES).reduce((sum, count) => sum + count, 0);
