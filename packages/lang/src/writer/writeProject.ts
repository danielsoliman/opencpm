import type { SourceFile } from "../parser/lines.ts";
import { periodsOn, type PeriodsOn } from "../parser/values.ts";
import { actualsOf, expectedFinishOf } from "../schema/actuals.ts";
import type { CalendarId } from "../schema/ids.ts";
import { SORT_ORDER, WEEKDAYS, type Weekday } from "../schema/keywords.ts";
import { requireSchedule } from "../schema/readSchedule.ts";
import { valuesInDisplayOrder } from "../schema/displayOrder.ts";
import { DEFAULTS, type Activity, type Calendar, type CodeDefinition, type Period, type Project, type Schedule, type WbsNode } from "../schema/schedule.ts";
import { formatWorkTime } from "../schema/workTime.ts";
import { planFiles, type Entry } from "./files.ts";
import { quote, spellBare, spellLag, spellMoment, spellPath } from "./spell.ts";

const INDENT = "    ";
const HOURS_PER_DAY_WITHOUT_A_CALENDAR = 24;
const NO_PERIODS: PeriodsOn = () => [];

const block = (header: string, properties: readonly (string | undefined)[]) =>
  [header, ...properties.filter((line) => line !== undefined).map((line) => `${INDENT}${line}`)].join("\n");

const spellPeriods = (periods: readonly Period[]) => periods.map((period) => `${period.start}-${period.end}`).join(" ");

function spellDays(days: readonly Weekday[]): string {
  const first = WEEKDAYS.indexOf(days[0]!);
  const contiguous = days.every((day, i) => WEEKDAYS.indexOf(day) === first + i);
  return contiguous && days.length > 1 ? `${days[0]}-${days[days.length - 1]}` : days.join(",");
}

function weekLines(week: Calendar["week"]): string[] {
  const groups = new Map<string, Weekday[]>();
  for (const day of WEEKDAYS) {
    if (week[day].length === 0) continue;
    const key = spellPeriods(week[day]);
    groups.set(key, [...(groups.get(key) ?? []), day]);
  }
  return [...groups].map(([periods, days]) => `${spellDays(days)} ${periods}`);
}

function calendarBlock(calendar: Calendar): string {
  const named = (name: string | undefined) => (name === undefined ? "" : ` ${quote(name)}`);
  return block(`calendar ${calendar.id} ${quote(calendar.name)}`, [
    calendar.scope === DEFAULTS.calendarScope ? undefined : `scope ${calendar.scope}`,
    `hours-per-day ${calendar.hoursPerDay}`,
    ...weekLines(calendar.week),
    ...calendar.exceptions.map((exception) =>
      exception.kind === "holiday"
        ? `holiday ${exception.date}${named(exception.name)}`
        : `work ${exception.date} ${spellPeriods(exception.periods)}${named(exception.name)}`,
    ),
  ]);
}

const sortOrderOf = (item: { sortOrder?: number | undefined }) => (item.sortOrder === undefined ? "" : ` ${SORT_ORDER} ${item.sortOrder}`);

function codeBlock(code: CodeDefinition): string {
  return block(`code ${spellBare(code.name)}`, [
    code.scope === DEFAULTS.codeScope ? undefined : `scope ${code.scope}`,
    code.maxLength === undefined ? undefined : `max-length ${code.maxLength}`,
    code.secure ? "secure yes" : undefined,
    code.sortOrder === undefined ? undefined : `${SORT_ORDER} ${code.sortOrder}`,
    ...valuesInDisplayOrder(code.values).map(
      (value) =>
        `value ${spellBare(value.value)}${value.description === "" ? "" : ` ${quote(value.description)}`}${sortOrderOf(value)}${value.color === undefined ? "" : ` color ${value.color}`}`,
    ),
  ]);
}

function writeChecked(schedule: Schedule): SourceFile[] {
  const { project } = schedule;
  const calendarById = new Map<string, Calendar>();
  for (const calendar of schedule.calendars) if (!calendarById.has(calendar.id)) calendarById.set(calendar.id, calendar);
  const periodsById = new Map<string, PeriodsOn>();
  const periodsOf = (id: CalendarId): PeriodsOn => {
    const calendar = calendarById.get(id);
    if (!calendar) return NO_PERIODS;
    let periods = periodsById.get(id);
    if (!periods) periodsById.set(id, (periods = periodsOn(calendar)));
    return periods;
  };
  const hoursOf = (id: CalendarId) => calendarById.get(id)?.hoursPerDay ?? calendarById.get(project.calendar)?.hoursPerDay ?? HOURS_PER_DAY_WITHOUT_A_CALENDAR;
  const activityById = new Map<string, Activity>();
  for (const activity of schedule.activities) if (!activityById.has(activity.id)) activityById.set(activity.id, activity);
  const calendarOf = (activity: Activity | undefined) => activity?.calendar ?? project.calendar;

  function projectBlock(project: Project): string {
    const { options } = project;
    const projectPeriods = periodsOf(project.calendar);
    const unlessDefault = (value: unknown, fallback: unknown, line: string) => (value === fallback ? undefined : line);
    const critical =
      options.critical.kind === "longest-path"
        ? "critical longest-path"
        : unlessDefault(options.critical.threshold, DEFAULTS.critical.threshold, `critical float-at-most ${formatWorkTime(options.critical.threshold, hoursOf(project.calendar))}`);
    return block(`project ${quote(project.name)}`, [
      `id ${spellBare(project.id)}`,
      `start ${spellMoment(project.start, "midnight", projectPeriods)}`,
      `data-date ${spellMoment(project.dataDate, "midnight", projectPeriods)}`,
      `calendar ${project.calendar}`,
      project.finishBy && `finish-by ${spellMoment(project.finishBy, "finish", projectPeriods)}`,
      `out-of-sequence ${options.outOfSequence}`,
      unlessDefault(options.lagCalendar, DEFAULTS.lagCalendar, `lag-calendar ${options.lagCalendar}`),
      unlessDefault(options.ssLagFrom, DEFAULTS.ssLagFrom, `ss-lag-from ${options.ssLagFrom}`),
      unlessDefault(options.totalFloat, DEFAULTS.totalFloat, `total-float ${options.totalFloat}`),
      critical,
      unlessDefault(options.openEndsCritical, DEFAULTS.openEndsCritical, `open-ends-critical ${options.openEndsCritical ? "yes" : "no"}`),
      unlessDefault(project.wbsSeparator, DEFAULTS.wbsSeparator, `wbs-separator ${spellBare(project.wbsSeparator)}`),
    ]);
  }

  function activityBlock(activity: Activity): string {
    const calendar = calendarOf(activity);
    const hours = hoursOf(calendar);
    const periods = periodsOf(calendar);
    const start = (moment: Parameters<typeof spellMoment>[0]) => spellMoment(moment, "start", periods);
    const finish = (moment: Parameters<typeof spellMoment>[0]) => spellMoment(moment, "finish", periods);

    const type =
      activity.kind === "activity" ? formatWorkTime(activity.duration, hours) : activity.kind === "milestone" ? `milestone ${activity.edge}` : "level-of-effort";

    const preds = activity.predecessors.map(
      (predecessor) => `${predecessor.id} ${predecessor.type}${spellLag(predecessor.lag, hoursOf(calendarOf(activityById.get(predecessor.id))))}`,
    );
    const { constraint } = activity;
    const constraintLine =
      constraint &&
      (constraint.kind === "as-late-as-possible"
        ? `constraint ${constraint.kind}`
        : `constraint ${constraint.kind} ${constraint.kind.startsWith("start") ? start(constraint.at) : finish(constraint.at)}`);

    let progressLine: string | undefined;
    const actuals = actualsOf(activity);
    const expectedFinish = expectedFinishOf(activity);
    const expectedFinishText = expectedFinish && `expected-finish ${activity.kind === "milestone" ? spellMoment(expectedFinish, activity.edge, periods) : finish(expectedFinish)}`;
    if (actuals.status === "complete") {
      const dates = activity.kind === "milestone" ? spellMoment(actuals.finish, activity.edge, periods) : `${start(actuals.start)} ${finish(actuals.finish)}`;
      progressLine = `progress complete ${dates}`;
    } else if (actuals.status === "in-progress") {
      const workLeft = actuals.remaining === undefined ? expectedFinishText : `remaining ${formatWorkTime(actuals.remaining, hours)}`;
      progressLine = [`progress started ${start(actuals.start)}`, ...(workLeft === undefined ? [] : [workLeft])].join(" ");
    }

    return block(`${activity.id} ${quote(activity.name)} ${type}`, [
      preds.length > 0 ? `preds ${preds.join(", ")}` : undefined,
      constraintLine,
      activity.calendar !== undefined && activity.calendar !== project.calendar ? `calendar ${activity.calendar}` : undefined,
      progressLine,
      actuals.status === "not-started" ? expectedFinishText : undefined,
      activity.codes.length > 0 ? `codes ${activity.codes.map((code) => `${spellBare(code.type)}=${spellBare(code.value)}`).join(" ")}` : undefined,
    ]);
  }

  const naming = (node: WbsNode) => ` ${quote(node.name)}${sortOrderOf(node)}`;
  const entryBlock = (entry: Entry) =>
    entry.kind === "activity" ? activityBlock(entry.activity) : `wbs ${spellPath(entry.path)}${entry.named === undefined ? "" : naming(entry.named)}`;

  return planFiles(schedule).map((file) => {
    const text =
      file.kind === "project"
        ? projectBlock(project)
        : file.kind === "calendar"
          ? calendarBlock(file.calendar)
          : file.kind === "code"
            ? codeBlock(file.code)
            : file.entries.map(entryBlock).join("\n\n");
    return { path: file.path, source: `${text}\n` };
  });
}

/** Writes a schedule as `.cpm` files: the project file, one file per calendar, one file per activity code, and files holding the WBS lines and activities. Values at their defaults are left out. Reading the files back with `parseProject` gives the same `Schedule`. Computed values are never written. Throws when given something that isn't a `Schedule`, naming the path and the problem as `readSchedule` would. */
export function writeProject(schedule: Schedule): SourceFile[] {
  return writeChecked(requireSchedule(schedule, "writeProject"));
}
