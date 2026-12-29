import type { Diagnostic, ErrorDiagnostic } from "../schema/diagnostic.ts";
import { sortDiagnostics } from "../schema/diagnostic.ts";
import type { CalendarId } from "../schema/ids.ts";
import { projectChecks } from "../schema/projectChecks.ts";
import { readShape } from "../schema/readSchedule.ts";
import { requireShape } from "../schema/requireInput.ts";
import type { Schedule, ScheduleInput, Source } from "../schema/schedule.ts";
import { partsToMinutes, type WorkTimeParts } from "../schema/workTime.ts";
import { parseActivityFile, type ParsedActivity, type ParsedConstraint } from "./activityFile.ts";
import { parseCalendarFile, type ParsedCalendar } from "./calendarFile.ts";
import { parseCodeFile } from "./codeFile.ts";
import { readLines, reportInto, sourceFilesSchema, type Fail, type LexedFile, type SourceFile } from "./lines.ts";
import { parseProjectFile, type ParsedProject } from "./projectFile.ts";
import { momentOf, periodsOn, type PeriodsOn, type TextMoment } from "./values.ts";

type ActivityInput = ScheduleInput["activities"][number];

const NO_PERIODS: PeriodsOn = () => [];

function firstById<T extends { id: string }>(items: readonly T[]): Map<string, T> {
  const byId = new Map<string, T>();
  for (const item of items) if (!byId.has(item.id)) byId.set(item.id, item);
  return byId;
}

function checkProjectFiles(lexed: readonly LexedFile[], errors: ErrorDiagnostic[]): LexedFile | undefined {
  const [first, ...extra] = lexed.filter((file) => file.kind === "project");
  if (!first) errors.push({ code: "C0102", where: { path: "project" }, message: "No project file: one file must start with a project line" });
  for (const file of extra) {
    const line = file.blocks[0]?.header;
    errors.push({
      code: "C0103",
      where: { file: file.path, line: line?.line ?? 1 },
      ...(line && { text: line.text }),
      message: `${file.path} is a second project file; ${first?.path} is the first`,
    });
  }
  return first;
}

function resolve(project: ParsedProject, calendars: readonly ParsedCalendar[], activities: readonly ParsedActivity[], projectFile: string, errors: ErrorDiagnostic[]) {
  const calendarById = firstById(calendars);
  const periodsById = new Map<string, PeriodsOn>();
  const periodsOf = (calendar: CalendarId): PeriodsOn => {
    const found = calendarById.get(calendar);
    if (!found) return NO_PERIODS;
    let periods = periodsById.get(calendar);
    if (!periods) periodsById.set(calendar, (periods = periodsOn(found)));
    return periods;
  };
  const minutes = (parts: WorkTimeParts, calendar: CalendarId) => partsToMinutes(parts, calendarById.get(calendar)?.hoursPerDay ?? 0);
  const activityById = firstById(activities);
  const calendarOf = (activity: ParsedActivity | undefined) => activity?.calendar ?? project.calendar;

  const failOn =
    (whose: string, where: Source): Fail =>
    (code, message) => {
      errors.push({ code, where, message: `${whose} ${message}` });
      return undefined;
    };

  function resolveActivity(activity: ParsedActivity): ActivityInput {
    const fail = failOn(`${activity.id}'s`, activity.source);
    const calendar = calendarOf(activity);
    const periods = periodsOf(calendar);
    const start = (moment: TextMoment) => momentOf(moment, "start", periods, fail);
    const finish = (moment: TextMoment) => momentOf(moment, "finish", periods, fail);
    const toDate = ({ status, expectedFinish }: { status: "not-started"; expectedFinish?: TextMoment }, edge: "start" | "finish") => ({
      status,
      ...(expectedFinish !== undefined && { expectedFinish: momentOf(expectedFinish, edge, periods, fail) }),
    });
    const constraint = (c: ParsedConstraint) =>
      c.kind === "as-late-as-possible" ? c : { kind: c.kind, at: c.kind.startsWith("start") ? start(c.at) : finish(c.at) };
    const constrained = (c: ParsedConstraint | undefined) => (c === undefined ? {} : { constraint: constraint(c) });

    const common = {
      id: activity.id,
      name: activity.name,
      wbs: activity.wbs,
      ...(activity.calendar !== undefined && { calendar: activity.calendar }),
      predecessors: activity.predecessors.map(({ id, type, lag }) => {
        const size = lag ? minutes(lag.time, calendarOf(activityById.get(id))) : 0;
        return { id, type, lag: lag?.negative && size > 0 ? -size : size };
      }),
      codes: activity.codes,
      source: activity.source,
    };

    switch (activity.kind) {
      case "activity": {
        const { progress } = activity;
        return {
          ...common,
          ...constrained(activity.constraint),
          kind: "activity",
          duration: minutes(activity.duration, calendar),
          progress:
            progress.status === "in-progress"
              ? {
                  status: "in-progress",
                  actualStart: start(progress.actualStart),
                  ...("remaining" in progress ? { remaining: minutes(progress.remaining, calendar) } : { expectedFinish: finish(progress.expectedFinish) }),
                }
              : progress.status === "complete"
                ? { status: "complete", actualStart: start(progress.actualStart), actualFinish: finish(progress.actualFinish) }
                : toDate(progress, "finish"),
        };
      }
      case "milestone": {
        const { progress, edge } = activity;
        return {
          ...common,
          ...constrained(activity.constraint),
          kind: "milestone",
          edge,
          progress: progress.status === "complete" ? { status: "complete", at: momentOf(progress.at, edge, periods, fail) } : toDate(progress, edge),
        };
      }
      case "level-of-effort": {
        const { progress } = activity;
        return {
          ...common,
          kind: "level-of-effort",
          progress:
            progress.status === "in-progress"
              ? { status: "in-progress", actualStart: start(progress.actualStart) }
              : progress.status === "complete"
                ? { status: "complete", actualStart: start(progress.actualStart), actualFinish: finish(progress.actualFinish) }
                : progress,
        };
      }
    }
  }

  const { critical, ...options } = project.options;
  const projectPeriods = periodsOf(project.calendar);
  const source = { file: projectFile, line: project.line };
  const failOnProject = failOn("The project's", source);
  const atMidnight = (moment: TextMoment) => momentOf(moment, "midnight", projectPeriods, failOnProject);

  return {
    project: {
      name: project.name,
      id: project.id,
      start: atMidnight(project.start),
      dataDate: atMidnight(project.dataDate),
      calendar: project.calendar,
      ...(project.finishBy && { finishBy: momentOf(project.finishBy, "finish", projectPeriods, failOnProject) }),
      options: {
        ...options,
        ...(critical && {
          critical: critical.kind === "longest-path" ? critical : { kind: critical.kind, threshold: minutes(critical.threshold, project.calendar) },
        }),
      },
      ...(project.wbsSeparator !== undefined && { wbsSeparator: project.wbsSeparator }),
      source,
    },
    calendars: [...calendars],
    activities: activities.map(resolveActivity),
  };
}

/** Reads a project's `.cpm` files into a `Schedule`. File names and folders carry no meaning; `path` only names a file in diagnostics. Returns a `schedule` only when nothing is wrong, with `diagnostics` empty; otherwise no `schedule` and every error found, sorted by code, then file and line. Never reads the disk. Throws only when `files` isn't a list of `{ path, source }` text, naming the problem; a schedule's own problems come back as `diagnostics`. */
export function parseProject(files: readonly SourceFile[]): { schedule?: Schedule; diagnostics: Diagnostic[] } {
  const errors: ErrorDiagnostic[] = [];
  const lexed = requireShape(sourceFilesSchema, files, "parseProject needs a list of { path, source } files").map((file) => readLines(file, reportInto(errors, file.path)));
  const projectFile = checkProjectFiles(lexed, errors);

  const calendars = lexed
    .filter((file) => file.kind === "calendar")
    .map((file) => parseCalendarFile(file, reportInto(errors, file.path)))
    .filter((calendar) => calendar !== undefined);
  const codes = lexed
    .filter((file) => file.kind === "code")
    .map((file) => parseCodeFile(file, reportInto(errors, file.path)))
    .filter((code) => code !== undefined);
  const hoursById = new Map<string, number>();
  for (const calendar of calendars) if (!hoursById.has(calendar.id)) hoursById.set(calendar.id, calendar.hoursPerDay);

  const project = projectFile && parseProjectFile(projectFile, reportInto(errors, projectFile.path), (id) => hoursById.get(id));
  const activityFiles = lexed
    .filter((file) => file.kind === "activities")
    .map((file) => parseActivityFile(file, reportInto(errors, file.path), (id) => hoursById.get(id ?? project?.calendar ?? "")));

  if (errors.length > 0 || !project || !projectFile) return { diagnostics: sortDiagnostics(errors) };

  const resolved = resolve(project, calendars, activityFiles.flatMap((file) => file.activities), projectFile.path, errors);
  if (errors.length > 0) return { diagnostics: sortDiagnostics(errors) };

  const read = readShape({ ...resolved, codes, wbs: activityFiles.flatMap((file) => file.wbs) });
  if (!read.schedule) return read;
  const named = new Set(read.schedule.wbs.map((node) => JSON.stringify(node.path)));
  const neverNamed = activityFiles
    .flatMap((file) => file.emptyReferences)
    .filter((reference) => !named.has(JSON.stringify(reference.path)))
    .map(({ path, source }): ErrorDiagnostic => ({ code: "C0503", where: source, message: `WBS ${path.join(".")} is never named` }));
  const problems = sortDiagnostics([...projectChecks(read.schedule), ...neverNamed]);
  return problems.length > 0 ? { diagnostics: problems } : { schedule: read.schedule, diagnostics: [] };
}
