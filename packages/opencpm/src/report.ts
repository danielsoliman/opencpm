import { expectedFinishes, formatWorkTime, type ActivityId, type ActivityResult, type Calculated, type Diagnostic, type Schedule } from "@opencpm/lang";

export const diagnosticLine = ({ where, code, message }: Diagnostic) =>
  `${"file" in where ? `${where.file}:${where.line}` : where.path} ${code} ${message}`;

export const shown = (moment: string) => moment.replace("T", " ");

export function columns(table: readonly (readonly string[])[]): string[] {
  const widths = table[0]!.map((_, column) => Math.max(...table.map((row) => row[column]!.length)));
  return table.map((row) => `  ${row.map((cell, column) => cell.padEnd(widths[column]!)).join("  ").trimEnd()}`);
}

function hoursPerDayByActivity(schedule: Schedule): Map<ActivityId, number> {
  const hoursByCalendar = new Map(schedule.calendars.map((calendar) => [calendar.id, calendar.hoursPerDay]));
  return new Map(
    schedule.activities.flatMap((activity) => {
      const hours = hoursByCalendar.get(activity.calendar ?? schedule.project.calendar);
      return hours === undefined ? [] : [[activity.id, hours] as const];
    }),
  );
}

type Scheduled = Extract<ActivityResult, { result: "scheduled" }>;
type RowOf = (id: ActivityId, cells: (result: Scheduled, workTime: (workHours: number) => string) => string[]) => string[][];

function rowsFrom(schedule: Schedule, { activities }: Calculated): RowOf {
  const hoursPerDay = hoursPerDayByActivity(schedule);
  const results = new Map(activities.map((result) => [result.id, result]));
  return (id, cells) => {
    const result = results.get(id);
    const hours = hoursPerDay.get(id);
    if (result?.result !== "scheduled" || hours === undefined) return [];
    return [[id, ...cells(result, (workHours) => formatWorkTime(Math.round(workHours * 60), hours))]];
  };
}

function criticalPathLines({ criticalPath }: Calculated, rowOf: RowOf): string[] {
  if (!criticalPath) return ["Critical path: not calculated"];
  const rows = criticalPath.flatMap((id) => rowOf(id, (result, workTime) => [shown(result.earlyStart), shown(result.earlyFinish), workTime(result.totalFloatHours)]));
  return ["Critical path:", ...columns([["ID", "Start", "Finish", "Total Float"], ...rows])];
}

function expectedFinishLines(schedule: Schedule, { calculated }: Calculated, rowOf: RowOf): string[] {
  const dated = expectedFinishes(schedule);
  if (dated.length === 0) return [];
  if (!calculated) return ["Expected finishes: not calculated"];
  const rows = dated.flatMap(({ activity, expectedFinish }) =>
    rowOf(activity.id, ({ earlyFinish, durations, totalFloatHours }, workTime) => [
      shown(expectedFinish),
      shown(earlyFinish),
      workTime(durations.plannedHours),
      workTime(durations.remainingHours),
      workTime(durations.atCompletionHours),
      workTime(totalFloatHours),
    ]),
  );
  return ["Expected finishes:", ...columns([["ID", "Expected", "Finish", "Planned", "Remaining", "At Completion", "Total Float"], ...rows])];
}

const PASSED_EXPECTED_FINISH: Diagnostic["code"] = "C0705";

export const ordinaryLines = ({ diagnostics }: Calculated): string[] => diagnostics.filter(({ code }) => code !== PASSED_EXPECTED_FINISH).map(diagnosticLine);

export function checkReport(schedule: Schedule, calculated: Calculated): string[] {
  const rowOf = rowsFrom(schedule, calculated);
  return [
    ...ordinaryLines(calculated),
    `Finish: ${calculated.project.finish ? shown(calculated.project.finish) : "not calculated"}`,
    `Activities: ${calculated.activities.length}`,
    ...criticalPathLines(calculated, rowOf),
    ...expectedFinishLines(schedule, calculated, rowOf),
  ];
}
