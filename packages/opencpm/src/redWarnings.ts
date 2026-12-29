import { passedExpectedFinishes, type Schedule } from "@opencpm/lang";
import type { P6Read } from "@opencpm/p6-xml";
import { columns, shown } from "./report.ts";

const RED = "\u001b[31m";
const DEFAULT_COLOR = "\u001b[39m";

type Terminal = { readonly isTTY?: boolean };

export function inRed(lines: readonly string[], output: Terminal, { NO_COLOR }: { readonly NO_COLOR?: string | undefined }): string[] {
  return output.isTTY === true && !NO_COLOR ? lines.map((line) => `${RED}${line}${DEFAULT_COLOR}`) : [...lines];
}

const onOneLine = (name: string) => name.replace(/\s+/g, " ");

export function passedExpectedFinishBlock(schedule: Schedule): string[] {
  const passed = passedExpectedFinishes(schedule);
  if (passed.length === 0) return [];
  const which = passed.length === 1 ? "1 activity isn't complete, and its" : `${passed.length} activities aren't complete, and their`;
  const rows = passed.map(({ activity, expectedFinish }) => [
    activity.id,
    onOneLine(activity.name),
    shown(expectedFinish),
    ...(activity.source ? [`${activity.source.file}:${activity.source.line}`] : []),
  ]);
  return [
    `WARNING: ${which} Expected Finish isn't after the data date, ${shown(schedule.project.dataDate)}`,
    ...columns(rows),
    "An activity here has 0 days remaining, so unfinished work looks finished. Get a new date from the field, or mark it complete.",
  ];
}

export function expectedFinishesNotUsedBlock({ schedule, expectedFinishesLeftOut }: P6Read): string[] {
  const names = new Map<string, string>(schedule.activities.map(({ id, name }) => [id, name]));
  const rows = expectedFinishesLeftOut.flatMap(({ id, date, reason }) => (reason === "option-off" ? [[id, onOneLine(names.get(id) ?? ""), shown(date)]] : []));
  if (rows.length === 0) return [];
  return [
    `WARNING: P6 wasn't using Expected Finish dates, so ${rows.length} ${rows.length === 1 ? "was" : "were"} left out`,
    ...columns(rows),
    'The remaining durations came in instead. To bring in the dates: turn on "Use expected finish dates" in P6, schedule the project, export, and import again.',
  ];
}
