import {
  displayOrder,
  requireSchedule,
  WEEKDAYS,
  whereOf,
  type Activity,
  type ActivityType,
  type Calendar,
  type CalendarException,
  type Diagnostic,
  type LocalDateTime,
  type Options,
  type Period,
  type Project,
  type Schedule,
  type WbsNode,
} from "@opencpm/lang";
import { ORDER, type FieldOf, type RecordKind } from "./order.ts";
import { serialize, type PrintedElement } from "./print.ts";
import {
  ACTIVITY_STATUS,
  ACTIVITY_TYPE,
  CALENDAR_SCOPE,
  CONSTRAINT,
  CRITICAL,
  LAG_CALENDAR,
  OUT_OF_SEQUENCE,
  RELATIONSHIP_TYPE,
  SS_LAG_FROM,
  TOTAL_FLOAT,
  WEEKDAY,
} from "./spellings.ts";

/** A `Diagnostic` with `severity: "warning"`. */
export type WarningDiagnostic = Extract<Diagnostic, { severity: "warning" }>;

/** What `exportP6Xml` returns: the `xml` with any warnings, or no `xml` and the diagnostics that stopped the export. */
export type ExportResult = { xml: string; diagnostics: WarningDiagnostic[] } | { xml?: never; diagnostics: Diagnostic[] };

const NAMESPACE = "http://xmlns.oracle.com/Primavera/P6/V18.8.1/API/BusinessObjects";
const PROJECT_OBJECT_ID = "1";

export const P6_CODE_LIMITS = { codeType: 40, codeValue: 60 } as const;

type FieldValue = string | readonly PrintedElement[] | undefined;

function record<Kind extends RecordKind>(
  kind: Kind,
  values: { readonly [Field in FieldOf<Kind>]?: FieldValue },
  attributes?: Readonly<Record<string, string>>,
): PrintedElement {
  const { element, fields }: { element: string; fields: readonly FieldOf<Kind>[] } = ORDER[kind];
  const children = fields.flatMap((field): readonly PrintedElement[] => {
    const value = values[field];
    if (value === undefined) return [];
    return typeof value === "string" ? [{ name: field, text: value, children: [] }] : value;
  });
  return { name: element, text: "", ...(attributes ? { attributes } : {}), children };
}

const hours = (minutes: number) => String(minutes / 60);
const dateTime = (value: LocalDateTime) => `${value}:00`;
const yesNo = (value: boolean) => (value ? "1" : "0");

const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const pad = (n: number) => String(n).padStart(2, "0");
const minutesOf = (clock: string) => {
  const [hoursPart = 0, minutesPart = 0] = clock.split(":").map(Number);
  return hoursPart * 60 + minutesPart;
};
const clockOf = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}:00`;

const workTime = (period: Period) => record("workTime", { Start: `${period.start}:00`, Finish: clockOf(minutesOf(period.end) - 1) });

function exceptionRecord(exception: CalendarException): PrintedElement {
  const workTimes = exception.kind === "holiday" ? [record("workTime", {})] : exception.periods.map(workTime);
  return record("holidayOrException", { Date: `${exception.date}T00:00:00`, WorkTime: workTimes });
}

const P6_PROFESSIONAL_NEEDS_ON_A_GLOBAL_CALENDAR = { IsDefault: yesNo(false), IsPersonal: yesNo(false) };

function calendarRecord(calendar: Calendar, objectId: string): PrintedElement {
  const exceptions = [...calendar.exceptions].sort((a, b) => compareText(a.date, b.date));
  return record("calendar", {
    HoursPerDay: String(calendar.hoursPerDay),
    ...(calendar.scope === "global" ? P6_PROFESSIONAL_NEEDS_ON_A_GLOBAL_CALENDAR : { ProjectObjectId: PROJECT_OBJECT_ID }),
    Name: calendar.name,
    ObjectId: objectId,
    Type: CALENDAR_SCOPE[calendar.scope],
    StandardWorkWeek: [
      record("standardWorkWeek", {
        StandardWorkHours: WEEKDAYS.map((day) => record("standardWorkHours", { DayOfWeek: WEEKDAY[day], WorkTime: calendar.week[day].map(workTime) })),
      }),
    ],
    HolidayOrExceptions: exceptions.length === 0 ? undefined : [record("holidayOrExceptions", { HolidayOrException: exceptions.map(exceptionRecord) })],
  });
}

const pathKey = (path: readonly string[]) => path.join("\u0000");

function lookup<Key>(what: string, objectIds: ReadonlyMap<Key, string>): (key: Key) => string {
  return (key) => {
    const objectId = objectIds.get(key);
    if (objectId === undefined) throw new Error(`The schedule names a ${what} it doesn't hold: ${String(key)}`);
    return objectId;
  };
}

function wbsInWritingOrder(wbs: Schedule["wbs"]): Schedule["wbs"] {
  const depth = Math.max(0, ...wbs.map((node) => node.path.length));
  return Array.from({ length: depth }, (_, level) => wbs.filter((node) => node.path.length === level + 1)).flat();
}

const sequenceNumber = (position: number) => String((position + 1) * 10);

function wbsSequenceNumbers(wbs: Schedule["wbs"]): Map<string, string> {
  const siblings = new Map<string, WbsNode[]>();
  for (const node of wbs) {
    const parent = pathKey(node.path.slice(0, -1));
    siblings.set(parent, [...(siblings.get(parent) ?? []), node]);
  }
  return new Map(
    [...siblings.values()].flatMap((group) =>
      displayOrder(group, (node) => node.path[node.path.length - 1]!).map((node, position) => [
        pathKey(node.path),
        node.sortOrder === undefined ? sequenceNumber(position) : String(node.sortOrder),
      ]),
    ),
  );
}

type FirstUse = { activity: Activity; activityIndex: number; codeIndex: number };
type CodeTypeUse = { name: string; firstUse: FirstUse; values: Map<string, FirstUse> };

function codesUsed(activities: readonly Activity[]): CodeTypeUse[] {
  const types = new Map<string, CodeTypeUse>();
  activities.forEach((activity, activityIndex) =>
    activity.codes.forEach((code, codeIndex) => {
      const firstUse = { activity, activityIndex, codeIndex };
      const type = types.get(code.type) ?? { name: code.type, firstUse, values: new Map() };
      types.set(code.type, type);
      if (!type.values.has(code.value)) type.values.set(code.value, firstUse);
    }),
  );
  return [...types.values()].sort((a, b) => compareText(a.name, b.name));
}

const whereFirstUsed = ({ activity, activityIndex, codeIndex }: FirstUse) => whereOf(activity.source, `activities[${activityIndex}].codes[${codeIndex}]`);

function tooLong(codeTypes: readonly CodeTypeUse[]): Diagnostic[] {
  const over = (field: string, text: string, limit: number, firstUse: FirstUse) =>
    text.length > limit ? [{ firstUse, message: `The ${field} "${text}" is ${text.length} characters; P6 holds at most ${limit}` }] : [];
  return codeTypes
    .flatMap((type) => [
      ...over("code type", type.name, P6_CODE_LIMITS.codeType, type.firstUse),
      ...[...type.values].flatMap(([value, firstUse]) => over("code value", value, P6_CODE_LIMITS.codeValue, firstUse)),
    ])
    .sort((a, b) => a.firstUse.activityIndex - b.firstUse.activityIndex || a.firstUse.codeIndex - b.firstUse.codeIndex)
    .map(({ firstUse, message }) => ({ code: "C1001", where: whereFirstUsed(firstUse), message }));
}

const floatAtMost = (hoursText: string) => `Total Float less than or equal to ${hoursText}h`;

const criticalRule = (critical: Options["critical"]) =>
  critical.kind === "longest-path" ? CRITICAL["longest-path"] : floatAtMost(hours(critical.threshold));

function ignoredByP6Professional(project: Project): WarningDiagnostic[] {
  const { outOfSequence, lagCalendar, ssLagFrom, totalFloat, critical, openEndsCritical } = project.options;
  const set = (what: string, uses: string, value: string) =>
    `P6 Professional ignores ${what} and uses ${uses}; after import, set ${value} in Schedule Options`;
  const messages = [
    outOfSequence !== "retained-logic" && set("the out-of-sequence setting", OUT_OF_SEQUENCE["retained-logic"], OUT_OF_SEQUENCE[outOfSequence]),
    lagCalendar !== "predecessor" && set("the lag calendar", LAG_CALENDAR.predecessor, LAG_CALENDAR[lagCalendar]),
    ssLagFrom !== "early-start" && set("where start-to-start lags start", "Early Start", "Actual Start"),
    totalFloat !== "finish" && set("how total float is computed", "Finish Float", TOTAL_FLOAT[totalFloat]),
    !(critical.kind === "float-at-most" && critical.threshold === 0) && set("the critical activity rule", floatAtMost("0"), criticalRule(critical)),
    openEndsCritical && "P6 Professional ignores Make open-ended activities critical and leaves it off; after import, turn it on in Schedule Options",
  ];
  return messages
    .filter((message) => message !== false)
    .map((message) => ({ code: "C1002", severity: "warning", where: whereOf(project.source, "project"), message }));
}

function activityType(activity: Activity): ActivityType {
  return activity.kind === "milestone" ? `milestone ${activity.edge}` : activity.kind;
}

function durations(activity: Activity): { PlannedDuration?: string; RemainingDuration?: string } {
  switch (activity.kind) {
    case "milestone":
      return { PlannedDuration: "0", RemainingDuration: "0" };
    case "level-of-effort":
      return {};
    case "activity": {
      const remaining = activity.progress.status === "not-started" ? activity.duration : activity.progress.status === "in-progress" ? activity.progress.remaining : 0;
      return { PlannedDuration: hours(activity.duration), RemainingDuration: hours(remaining) };
    }
  }
}

function actualDates(activity: Activity): { ActualStartDate?: string; ActualFinishDate?: string } {
  const progress = activity.progress;
  if (progress.status === "not-started") return {};
  if ("at" in progress) return activity.kind === "milestone" && activity.edge === "start" ? { ActualStartDate: dateTime(progress.at) } : { ActualFinishDate: dateTime(progress.at) };
  return {
    ActualStartDate: dateTime(progress.actualStart),
    ...("actualFinish" in progress ? { ActualFinishDate: dateTime(progress.actualFinish) } : {}),
  };
}

function exportChecked(schedule: Schedule): ExportResult {
  const codeTypes = codesUsed(schedule.activities);
  const diagnostics = tooLong(codeTypes);
  if (diagnostics.length > 0) return { diagnostics };

  let lastObjectId = Number(PROJECT_OBJECT_ID);
  const nextObjectId = () => String(++lastObjectId);

  const { project } = schedule;
  const calendarObjectId = lookup("calendar", new Map(schedule.calendars.map((calendar) => [calendar.id, nextObjectId()])));
  const calendarRecords = (scope: Calendar["scope"]) =>
    schedule.calendars.filter((calendar) => calendar.scope === scope).map((calendar) => calendarRecord(calendar, calendarObjectId(calendar.id)));

  const wbs = wbsInWritingOrder(schedule.wbs);
  const wbsObjectId = lookup("WBS path", new Map(wbs.map((node) => [pathKey(node.path), nextObjectId()])));
  const wbsSequenceNumber = lookup("WBS path", wbsSequenceNumbers(wbs));

  const codeTypeObjectId = lookup("code type", new Map(codeTypes.map((type) => [type.name, nextObjectId()])));
  const codeValues = codeTypes.flatMap((type) =>
    [...type.values.keys()].sort(compareText).map((value, position) => ({ type: type.name, value, objectId: nextObjectId(), position })),
  );
  const codeValueObjectId = lookup("code value", new Map(codeValues.map(({ type, value, objectId }) => [pathKey([type, value]), objectId])));

  const activityObjectId = lookup("activity", new Map(schedule.activities.map((activity) => [activity.id, nextObjectId()])));

  const relationships = schedule.activities.flatMap((successor) =>
    successor.predecessors.map((predecessor) =>
      record("relationship", {
        Lag: hours(predecessor.lag),
        ObjectId: nextObjectId(),
        PredecessorActivityObjectId: activityObjectId(predecessor.id),
        PredecessorProjectObjectId: PROJECT_OBJECT_ID,
        SuccessorActivityObjectId: activityObjectId(successor.id),
        SuccessorProjectObjectId: PROJECT_OBJECT_ID,
        Type: RELATIONSHIP_TYPE[predecessor.type],
      }),
    ),
  );

  const projectRecord = record("project", {
    ActivityDefaultCalendarObjectId: calendarObjectId(project.calendar),
    ComputeTotalFloatType: TOTAL_FLOAT[project.options.totalFloat],
    CriticalActivityFloatLimit: project.options.critical.kind === "float-at-most" ? hours(project.options.critical.threshold) : undefined,
    CriticalActivityPathType: CRITICAL[project.options.critical.kind],
    DataDate: dateTime(project.dataDate),
    Id: project.id,
    MakeOpenEndedActivitiesCritical: yesNo(project.options.openEndsCritical),
    MustFinishByDate: project.finishBy === undefined ? undefined : dateTime(project.finishBy),
    Name: project.name,
    ObjectId: PROJECT_OBJECT_ID,
    OutOfSequenceScheduleType: OUT_OF_SEQUENCE[project.options.outOfSequence],
    PlannedStartDate: dateTime(project.start),
    RelationshipLagCalendar: LAG_CALENDAR[project.options.lagCalendar],
    StartToStartLagCalculationType: SS_LAG_FROM[project.options.ssLagFrom],
    WBSCodeSeparator: project.wbsSeparator,
    Calendar: calendarRecords("project"),
    WBS: wbs.map((node) =>
      record("wbs", {
        Code: node.path.at(-1) ?? "",
        Name: node.name,
        ObjectId: wbsObjectId(pathKey(node.path)),
        ParentObjectId: node.path.length === 1 ? undefined : wbsObjectId(pathKey(node.path.slice(0, -1))),
        ProjectObjectId: PROJECT_OBJECT_ID,
        SequenceNumber: wbsSequenceNumber(pathKey(node.path)),
      }),
    ),
    ActivityCodeType: codeTypes.map((type, position) =>
      record("codeType", {
        Length: String(Math.max(...[...type.values.keys()].map((value) => value.length))),
        Name: type.name,
        ObjectId: codeTypeObjectId(type.name),
        ProjectObjectId: PROJECT_OBJECT_ID,
        Scope: "Project",
        SequenceNumber: sequenceNumber(position),
      }),
    ),
    ActivityCode: codeValues.map(({ type, value, objectId, position }) =>
      record("codeValue", {
        CodeTypeObjectId: codeTypeObjectId(type),
        CodeValue: value,
        ObjectId: objectId,
        ProjectObjectId: PROJECT_OBJECT_ID,
        SequenceNumber: sequenceNumber(position),
      }),
    ),
    Activity: schedule.activities.map((activity) =>
      record("activity", {
        ...actualDates(activity),
        CalendarObjectId: calendarObjectId(activity.calendar ?? project.calendar),
        Id: activity.id,
        Name: activity.name,
        ObjectId: activityObjectId(activity.id),
        ...durations(activity),
        PrimaryConstraintDate: activity.constraint && "at" in activity.constraint ? dateTime(activity.constraint.at) : undefined,
        PrimaryConstraintType: activity.constraint ? CONSTRAINT[activity.constraint.kind] : undefined,
        ProjectObjectId: PROJECT_OBJECT_ID,
        Status: ACTIVITY_STATUS[activity.progress.status],
        Type: ACTIVITY_TYPE[activityType(activity)],
        WBSObjectId: activity.wbs.length === 0 ? undefined : wbsObjectId(pathKey(activity.wbs)),
        Code: activity.codes.map((code) =>
          record("code", { TypeObjectId: codeTypeObjectId(code.type), ValueObjectId: codeValueObjectId(pathKey([code.type, code.value])) }),
        ),
      }),
    ),
    Relationship: relationships,
  });

  const projectList: PrintedElement = {
    name: "ProjectList",
    text: "",
    children: [record("projectListEntry", { Id: project.id, Name: project.name }, { ObjectId: PROJECT_OBJECT_ID })],
  };
  const root: PrintedElement = { name: "APIBusinessObjects", text: "", attributes: { xmlns: NAMESPACE }, children: [projectList, ...calendarRecords("global"), projectRecord] };
  return { xml: serialize(root), diagnostics: ignoredByP6Professional(project) };
}

/** Exports a schedule as P6 XML for P6 to import and calculate. Writes no computed dates. Warns about options P6 Professional ignores, and returns no `xml` when a value doesn't fit P6, such as a code value too long. Expects a schedule that loaded without errors: throws when a calendar, predecessor or WBS path the schedule names isn't in it, and when given something that isn't a `Schedule`, naming the path and the problem as `readSchedule` would. */
export function exportP6Xml(schedule: Schedule): ExportResult {
  return exportChecked(requireSchedule(schedule, "exportP6Xml"));
}
