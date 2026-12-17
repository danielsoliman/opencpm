import { formatWorkTime, type ActivityId, type Calculated, type Diagnostic, type Schedule } from "@opencpm/lang";

export const diagnosticLine = ({ where, code, message }: Diagnostic) =>
  `${"file" in where ? `${where.file}:${where.line}` : where.path} ${code} ${message}`;

const shown = (moment: string) => moment.replace("T", " ");

function hoursPerDayByActivity(schedule: Schedule): Map<ActivityId, number> {
  const hoursByCalendar = new Map(schedule.calendars.map((calendar) => [calendar.id, calendar.hoursPerDay]));
  return new Map(
    schedule.activities.flatMap((activity) => {
      const hours = hoursByCalendar.get(activity.calendar ?? schedule.project.calendar);
      return hours === undefined ? [] : [[activity.id, hours] as const];
    }),
  );
}

function criticalPathLines(schedule: Schedule, calculated: Calculated): string[] {
  if (!calculated.criticalPath) return ["Critical path: not calculated"];
  const hoursPerDay = hoursPerDayByActivity(schedule);
  const results = new Map(calculated.activities.map((result) => [result.id, result]));
  const rows = calculated.criticalPath.flatMap((id) => {
    const result = results.get(id);
    const hours = hoursPerDay.get(id);
    if (result?.result !== "scheduled" || hours === undefined) return [];
    return [[id, shown(result.earlyStart), shown(result.earlyFinish), formatWorkTime(Math.round(result.totalFloatHours * 60), hours)]];
  });
  const table = [["ID", "Start", "Finish", "Total Float"], ...rows];
  const widths = table[0]!.map((_, column) => Math.max(...table.map((row) => row[column]!.length)));
  return ["Critical path:", ...table.map((row) => `  ${row.map((cell, column) => cell.padEnd(widths[column]!)).join("  ").trimEnd()}`)];
}

export const checkReport = (schedule: Schedule, calculated: Calculated): string[] => [
  ...calculated.diagnostics.map(diagnosticLine),
  `Finish: ${calculated.project.finish ? shown(calculated.project.finish) : "not calculated"}`,
  `Activities: ${calculated.activities.length}`,
  ...criticalPathLines(schedule, calculated),
];
