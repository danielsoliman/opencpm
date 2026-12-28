import { passedExpectedFinishes, type Schedule } from "@opencpm/lang";
import { columns, shown } from "./report.ts";

const RED = "\u001b[31m";
const DEFAULT_COLOR = "\u001b[39m";

type Terminal = { readonly isTTY?: boolean };

export function inRed(lines: readonly string[], output: Terminal, { NO_COLOR }: { readonly NO_COLOR?: string | undefined }): string[] {
  return output.isTTY === true && !NO_COLOR ? lines.map((line) => `${RED}${line}${DEFAULT_COLOR}`) : [...lines];
}

export function passedExpectedFinishBlock(schedule: Schedule): string[] {
  const passed = passedExpectedFinishes(schedule);
  if (passed.length === 0) return [];
  const which = passed.length === 1 ? "1 activity isn't complete, and its" : `${passed.length} activities aren't complete, and their`;
  const rows = passed.map(({ activity, expectedFinish }) => [
    activity.id,
    activity.name.replace(/\s+/g, " "),
    shown(expectedFinish),
    ...(activity.source ? [`${activity.source.file}:${activity.source.line}`] : []),
  ]);
  return [
    `WARNING: ${which} Expected Finish isn't after the data date, ${shown(schedule.project.dataDate)}`,
    ...columns(rows),
    "An activity here has 0 days remaining, so unfinished work looks finished. Get a new date from the field, or mark it complete.",
  ];
}
