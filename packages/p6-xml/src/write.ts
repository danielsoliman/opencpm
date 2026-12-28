import {
  expectedFinishOf,
  codesInDisplayOrder,
  displayOrder,
  requireSchedule,
  WEEKDAYS,
  whereOf,
  type Activity,
  type ActivityType,
  type Calendar,
  type CalendarException,
  type CodeDefinition,
  type Diagnostic,
  type LocalDateTime,
  type Options,
  type Period,
  type Project,
  type Schedule,
  type Source,
  type WbsNode,
} from "@opencpm/lang";
import { ORDER, type FieldOf, type RecordKind } from "./order.ts";
import { asXmlHoldsIt, charactersNotInXml, serialize, type PrintedElement } from "./print.ts";
import {
  ACTIVITY_STATUS,
  ACTIVITY_TYPE,
  CALENDAR_SCOPE,
  CODE_SCOPE,
  CONSTRAINT,
  CRITICAL,
  LAG_CALENDAR,
  OUT_OF_SEQUENCE,
  RELATIONSHIP_TYPE,
  SECURE,
  SS_LAG_FROM,
  TOTAL_FLOAT,
  WEEKDAY,
} from "./spellings.ts";

/** A `Diagnostic` with `severity: "warning"`. */
export type WarningDiagnostic = Extract<Diagnostic, { severity: "warning" }>;

/** What `exportP6Xml` returns: the `xml` with any warnings. */
export type ExportResult = { xml: string; diagnostics: WarningDiagnostic[] };

const NAMESPACE = "http://xmlns.oracle.com/Primavera/P6/V18.8.1/API/BusinessObjects";
const XSI_NAMESPACE = "http://www.w3.org/2001/XMLSchema-instance";
const PROJECT_OBJECT_ID = "1";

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

const NO_WORK_TIME = record("workTime", {}, { "xsi:nil": "true" });

const workTimesOf = (periods: readonly Period[]) => (periods.length === 0 ? [NO_WORK_TIME] : periods.map(workTime));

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
        StandardWorkHours: WEEKDAYS.map((day) => record("standardWorkHours", { DayOfWeek: WEEKDAY[day], WorkTime: workTimesOf(calendar.week[day]) })),
      }),
    ],
    HolidayOrExceptions: exceptions.length === 0 ? undefined : [record("holidayOrExceptions", { HolidayOrException: exceptions.map(exceptionRecord) })],
  });
}

const pathKey = (path: readonly string[]) => JSON.stringify(path);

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

const writtenAtTop = (code: CodeDefinition) => code.scope === "global";

function writtenAsProjectCodes(codes: readonly CodeDefinition[]): WarningDiagnostic[] {
  return codes.flatMap((code, i): WarningDiagnostic[] =>
    code.scope === "eps"
      ? [
          {
            code: "C1003",
            severity: "warning",
            where: whereOf(code.source, `codes[${i}]`),
            message: `"${code.name}" is an EPS code; the export writes it as a Project code`,
          },
        ]
      : [],
  );
}

const codePoint = (character: string) => `U+${character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`;

function writtenWithoutSomeCharacters({ project, calendars, codes, wbs, activities }: Schedule): WarningDiagnostic[] {
  const replaced = (what: string, text: string, source: Source | undefined, path: string): WarningDiagnostic[] => {
    const characters = charactersNotInXml(text);
    if (characters.length === 0) return [];
    const message = `The ${what} holds ${characters.map(codePoint).join(" and ")}, which P6 XML can't hold; the export writes "${asXmlHoldsIt(text)}"`;
    return [{ code: "C1004", severity: "warning", where: whereOf(source, path), message }];
  };
  return [
    ...replaced("project name", project.name, project.source, "project.name"),
    ...replaced("project ID", project.id, project.source, "project.id"),
    ...replaced("WBS separator", project.wbsSeparator, project.source, "project.wbsSeparator"),
    ...calendars.flatMap(({ name, source }, i) => replaced("calendar name", name, source, `calendars[${i}].name`)),
    ...codes.flatMap(({ name, source, values }, i) => [
      ...replaced("code name", name, source, `codes[${i}].name`),
      ...values.flatMap((value, j) => [
        ...replaced("code value", value.value, value.source, `codes[${i}].values[${j}].value`),
        ...replaced("code description", value.description, value.source, `codes[${i}].values[${j}].description`),
      ]),
    ]),
    ...wbs.flatMap(({ path, name, source }, i) => [
      ...replaced("WBS code", path.at(-1) ?? "", source, `wbs[${i}].path[${path.length - 1}]`),
      ...replaced("WBS name", name, source, `wbs[${i}].name`),
    ]),
    ...activities.flatMap(({ name, source }, i) => replaced("activity name", name, source, `activities[${i}].name`)),
  ];
}

const ownOrNext = (sortOrder: number | undefined, position: number) => (sortOrder === undefined ? sequenceNumber(position) : String(sortOrder));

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

function remainingMinutes({ duration, progress }: Extract<Activity, { kind: "activity" }>): number | undefined {
  switch (progress.status) {
    case "not-started":
      return progress.expectedFinish === undefined ? duration : undefined;
    case "in-progress":
      return progress.remaining;
    case "complete":
      return 0;
  }
}

function durations(activity: Activity): { PlannedDuration?: string; RemainingDuration?: string } {
  switch (activity.kind) {
    case "milestone":
      return { PlannedDuration: "0", RemainingDuration: "0" };
    case "level-of-effort":
      return {};
    case "activity": {
      const remaining = remainingMinutes(activity);
      return { PlannedDuration: hours(activity.duration), ...(remaining === undefined ? {} : { RemainingDuration: hours(remaining) }) };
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
  let lastObjectId = Number(PROJECT_OBJECT_ID);
  const nextObjectId = () => String(++lastObjectId);

  const { project } = schedule;
  const calendarObjectId = lookup("calendar", new Map(schedule.calendars.map((calendar) => [calendar.id, nextObjectId()])));
  const calendarRecords = (scope: Calendar["scope"]) =>
    schedule.calendars.filter((calendar) => calendar.scope === scope).map((calendar) => calendarRecord(calendar, calendarObjectId(calendar.id)));

  const wbs = wbsInWritingOrder(schedule.wbs);
  const wbsObjectId = lookup("WBS path", new Map(wbs.map((node) => [pathKey(node.path), nextObjectId()])));
  const wbsSequenceNumber = lookup("WBS path", wbsSequenceNumbers(wbs));

  const codes = codesInDisplayOrder(schedule.codes).map((code, position) => ({ code, objectId: nextObjectId(), sequenceNumber: ownOrNext(code.sortOrder, position) }));
  const codeValues = codes.flatMap(({ code, objectId: typeObjectId }) =>
    code.values.map((value, position) => ({ code, typeObjectId, value, objectId: nextObjectId(), sequenceNumber: ownOrNext(value.sortOrder, position) })),
  );
  const codeTypeObjectId = lookup("code", new Map(codes.map(({ code, objectId }) => [code.name, objectId])));
  const codeValueObjectId = lookup("code value", new Map(codeValues.map(({ code, value, objectId }) => [pathKey([code.name, value.value]), objectId])));
  const codeTypeRecords = (atTop: boolean) =>
    codes
      .filter(({ code }) => writtenAtTop(code) === atTop)
      .map(({ code, objectId, sequenceNumber: position }) =>
        record("codeType", {
          IsSecureCode: SECURE[code.secure ? "yes" : "no"],
          Length: code.maxLength === undefined ? undefined : String(code.maxLength),
          Name: code.name,
          ObjectId: objectId,
          ProjectObjectId: atTop ? undefined : PROJECT_OBJECT_ID,
          Scope: CODE_SCOPE[atTop ? code.scope : "project"],
          SequenceNumber: position,
        }),
      );
  const codeValueRecords = (atTop: boolean) =>
    codeValues
      .filter(({ code }) => writtenAtTop(code) === atTop)
      .map(({ typeObjectId, value, objectId, sequenceNumber: position }) =>
        record("codeValue", {
          CodeTypeObjectId: typeObjectId,
          CodeValue: value.value,
          Color: value.color === undefined ? undefined : `#${value.color}`,
          Description: value.description,
          ObjectId: objectId,
          ProjectObjectId: atTop ? undefined : PROJECT_OBJECT_ID,
          SequenceNumber: position,
        }),
      );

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
    UseExpectedFinishDates: schedule.activities.some((activity) => expectedFinishOf(activity) !== undefined) ? yesNo(true) : undefined,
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
    ActivityCodeType: codeTypeRecords(false),
    ActivityCode: codeValueRecords(false),
    Activity: schedule.activities.map((activity) => {
      const expectedFinish = expectedFinishOf(activity);
      return record("activity", {
        ...actualDates(activity),
        CalendarObjectId: calendarObjectId(activity.calendar ?? project.calendar),
        ExpectedFinishDate: expectedFinish === undefined ? undefined : dateTime(expectedFinish),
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
      });
    }),
    Relationship: relationships,
  });

  const projectList: PrintedElement = {
    name: "ProjectList",
    text: "",
    children: [record("projectListEntry", { Id: project.id, Name: project.name }, { ObjectId: PROJECT_OBJECT_ID })],
  };
  const root: PrintedElement = {
    name: "APIBusinessObjects",
    text: "",
    attributes: { xmlns: NAMESPACE, "xmlns:xsi": XSI_NAMESPACE },
    children: [projectList, ...calendarRecords("global"), ...codeTypeRecords(true), ...codeValueRecords(true), projectRecord],
  };
  return { xml: serialize(root), diagnostics: [...ignoredByP6Professional(project), ...writtenAsProjectCodes(schedule.codes), ...writtenWithoutSomeCharacters(schedule)] };
}

/** Exports a schedule as P6 XML for P6 to import and calculate. Writes no computed dates. An activity with an Expected Finish is written with no remaining duration, and "Use expected finish dates" is turned on, so P6 works the duration out. Warns about options P6 Professional ignores. Writes every activity code and value the schedule declares, used or not; a Global code goes at the top of the file, and an EPS code goes inside the project as a Project code with a C1003 warning. A character XML can't hold, such as an invisible control character in a name, is written as `�` with a C1004 warning. Expects a schedule that loaded without errors: throws when a calendar, predecessor, WBS path or code the schedule names isn't in it, and when given something that isn't a `Schedule`, naming the path and the problem as `readSchedule` would. */
export function exportP6Xml(schedule: Schedule): ExportResult {
  return exportChecked(requireSchedule(schedule, "exportP6Xml"));
}
