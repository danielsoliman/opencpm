import { XMLParser } from "fast-xml-parser";
import {
  projectIdSchema,
  readSchedule,
  type DatedConstraintKind,
  type Diagnostic,
  type LocalDateTime,
  type Options,
  type ProjectId,
  type RelationshipType,
  type Schedule,
  type ScheduleInput,
  type Weekday,
} from "@opencpm/lang";
import { calendarIdMaker } from "./calendarIds.ts";
import { keepRead, notRead, type NotRead } from "./fields.ts";
import { wbsPaths, type P6Wbs } from "./wbs.ts";

export type XmlElement = { name: string; text: string; children: XmlElement[] };

export type P6ObjectId = string & { readonly brand: "P6ObjectId" };

export type RecordedLimitation = "resource-dependent" | "expected-finish" | "suspend-resume";

export type StoredDates = {
  earlyStart?: LocalDateTime;
  earlyFinish?: LocalDateTime;
  lateStart?: LocalDateTime;
  lateFinish?: LocalDateTime;
};

export type P6Activity = { objectId: P6ObjectId; limitations: RecordedLimitation[]; stored: StoredDates };

export type P6Read = {
  schedule: Schedule;
  activities: ReadonlyMap<string, P6Activity>;
  useExpectedFinishDates: boolean;
  notRead: NotRead;
};

export type ReadResult = { read: P6Read; diagnostics: [] } | { read?: never; diagnostics: Diagnostic[] };

type OrderedNode = { [name: string]: OrderedNode[] | string };

const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: true,
  ignoreDeclaration: true,
  removeNSPrefix: true,
  trimValues: true,
  parseTagValue: false,
});

function toElement(name: string, nodes: OrderedNode[]): XmlElement {
  const children: XmlElement[] = [];
  let text = "";
  for (const node of nodes) {
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === "string") text += value;
      else children.push(toElement(key, value));
    }
  }
  return { name, text, children };
}

export function parseXml(xml: string): XmlElement {
  const top = toElement("", parser.parse(xml) as OrderedNode[]).children;
  if (top.length !== 1 || !top[0]) throw new Error(`Expected one root element, found ${top.length}`);
  return top[0];
}

const children = (element: XmlElement, name: string) => element.children.filter((child) => child.name === name);

function text(element: XmlElement, name: string): string | undefined {
  const found = element.children.find((child) => child.name === name)?.text.trim();
  return found === "" ? undefined : found;
}

function required(element: XmlElement, name: string, where: string): string {
  const found = text(element, name);
  if (found === undefined) throw new Error(`${where}: missing <${name}>`);
  return found;
}

function projectIdOf(project: XmlElement): ProjectId {
  const id = required(project, "Id", "Project");
  const parsed = projectIdSchema.safeParse(id);
  if (!parsed.success) throw new Error(`the project ID "${id}" isn't 1 to 40 characters on one line`);
  return parsed.data;
}

const objectIdAt = (element: XmlElement, name: string) => text(element, name) as P6ObjectId | undefined;

function objectIdOf(element: XmlElement, where: string): P6ObjectId {
  const id = objectIdAt(element, "ObjectId");
  if (id === undefined) throw new Error(`${where}: missing <ObjectId>`);
  return id;
}

function unknownValue(what: string, value: string): never {
  throw new Error(`Unknown ${what} "${value}"`);
}

function lookup<T>(table: Readonly<Record<string, T>>, value: string, what: string): T {
  const found = Object.hasOwn(table, value) ? table[value] : undefined;
  return found === undefined ? unknownValue(what, value) : found;
}

const P6_DATE_TIME = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(:\d{2})?$/;

function dateTime(raw: string): LocalDateTime {
  const match = P6_DATE_TIME.exec(raw);
  if (!match?.[1]) throw new Error(`Bad P6 date "${raw}"`);
  return match[1] as LocalDateTime;
}

function optionalDateTime(element: XmlElement, name: string): LocalDateTime | undefined {
  const raw = text(element, name);
  return raw === undefined ? undefined : dateTime(raw);
}

const minutesFromHours = (raw: string | undefined) => Math.round(Number(raw ?? "0") * 60);

const WEEKDAYS: Record<string, Weekday> = {
  Monday: "mon",
  Tuesday: "tue",
  Wednesday: "wed",
  Thursday: "thu",
  Friday: "fri",
  Saturday: "sat",
  Sunday: "sun",
};

function clock(raw: string): string {
  const match = /^(\d{2}):(\d{2})/.exec(raw);
  if (!match?.[1] || !match[2]) throw new Error(`Bad P6 time "${raw}"`);
  return `${match[1]}:${match[2]}`;
}

function inclusiveFinish(raw: string): string {
  const [hours = 0, minutes = 0] = clock(raw).split(":").map(Number);
  if (minutes !== 29 && minutes !== 59) return clock(raw);
  const end = hours * 60 + minutes + 1;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(end / 60))}:${pad(end % 60)}`;
}

function periods(holder: XmlElement) {
  return children(holder, "WorkTime").flatMap((workTime) => {
    const start = text(workTime, "Start");
    const finish = text(workTime, "Finish");
    return start === undefined || finish === undefined ? [] : [{ start: clock(start), end: inclusiveFinish(finish) }];
  });
}

type CalendarInput = ScheduleInput["calendars"][number];

function calendarInput(element: XmlElement, id: string): CalendarInput {
  const where = `Calendar ${id}`;
  const week: CalendarInput["week"] = {};
  for (const day of children(children(element, "StandardWorkWeek")[0] ?? element, "StandardWorkHours")) {
    week[lookup(WEEKDAYS, required(day, "DayOfWeek", where), "DayOfWeek")] = periods(day);
  }
  const exceptions = children(element, "HolidayOrExceptions").flatMap((holder) =>
    children(holder, "HolidayOrException").map((exception) => {
      const date = dateTime(required(exception, "Date", where)).slice(0, 10);
      const [first, ...rest] = periods(exception);
      return first ? { date, kind: "work" as const, periods: [first, ...rest] } : { date, kind: "holiday" as const };
    }),
  );
  return {
    id,
    name: text(element, "Name") ?? "",
    hoursPerDay: Number(required(element, "HoursPerDay", where)),
    week,
    exceptions,
  };
}

const OUT_OF_SEQUENCE: Record<string, Options["outOfSequence"]> = {
  "Progress Override": "progress-override",
  "Retained Logic": "retained-logic",
  "Actual Dates": "actual-dates",
};

const LAG_CALENDAR: Record<string, Options["lagCalendar"]> = {
  "Predecessor Activity Calendar": "predecessor",
  "Successor Activity Calendar": "successor",
  "24 Hour Calendar": "24-hour",
  "Project Default Calendar": "project-default",
};

const SS_LAG_FROM: Record<string, Options["ssLagFrom"]> = { "1": "early-start", "0": "actual-start" };

const TOTAL_FLOAT: Record<string, Options["totalFloat"]> = {
  "Start Float = Late Start - Early Start": "start",
  "Finish Float = Late Finish - Early Finish": "finish",
  "Smallest of Start Float and Finish Float": "smallest",
};

const RELATIONSHIP_TYPES: Record<string, RelationshipType> = {
  "Finish to Start": "FS",
  "Start to Start": "SS",
  "Finish to Finish": "FF",
  "Start to Finish": "SF",
};

const DATED_CONSTRAINTS: Record<string, DatedConstraintKind> = {
  "Start On": "start-on",
  "Start On or Before": "start-on-or-before",
  "Start On or After": "start-on-or-after",
  "Finish On": "finish-on",
  "Finish On or Before": "finish-on-or-before",
  "Finish On or After": "finish-on-or-after",
};

const MANDATORY_CONSTRAINTS = new Set(["Mandatory Start", "Mandatory Finish"]);

function optionsInput(project: XmlElement): ScheduleInput["project"]["options"] {
  const where = "Project";
  const option = (name: string) => text(project, name);
  const pathType = required(project, "CriticalActivityPathType", where);
  const critical =
    pathType === "Longest Path"
      ? { kind: "longest-path" as const }
      : pathType === "Critical Float"
        ? { kind: "float-at-most" as const, threshold: minutesFromHours(option("CriticalActivityFloatLimit")) }
        : unknownValue("CriticalActivityPathType", pathType);
  const lagCalendar = option("RelationshipLagCalendar");
  const ssLagFrom = option("StartToStartLagCalculationType");
  const totalFloat = option("ComputeTotalFloatType");
  return {
    outOfSequence: lookup(OUT_OF_SEQUENCE, required(project, "OutOfSequenceScheduleType", where), "OutOfSequenceScheduleType"),
    ...(lagCalendar === undefined ? {} : { lagCalendar: lookup(LAG_CALENDAR, lagCalendar, "RelationshipLagCalendar") }),
    ...(ssLagFrom === undefined ? {} : { ssLagFrom: lookup(SS_LAG_FROM, ssLagFrom, "StartToStartLagCalculationType") }),
    ...(totalFloat === undefined ? {} : { totalFloat: lookup(TOTAL_FLOAT, totalFloat, "ComputeTotalFloatType") }),
    critical,
    openEndsCritical: option("MakeOpenEndedActivitiesCritical") === "1",
  };
}

type ActivityInput = ScheduleInput["activities"][number];

type ActivityContext = {
  calendarIdOf: (objectId: P6ObjectId | undefined, where: string) => string;
  wbsOf: (objectId: P6ObjectId | undefined) => string[];
  codeOf: (code: XmlElement, where: string) => { type: string; value: string };
  predecessorsOf: (objectId: P6ObjectId) => ActivityInput["predecessors"];
};

function constraintOf(element: XmlElement, where: string, diagnostics: Diagnostic[]): ActivityInput["constraint"] {
  const secondary = text(element, "SecondaryConstraintType");
  if (secondary !== undefined) {
    diagnostics.push({ code: "C0901", where: { path: `${where}.SecondaryConstraintType` }, message: `Secondary constraint "${secondary}"` });
  }
  const primary = text(element, "PrimaryConstraintType");
  if (primary === undefined) return undefined;
  if (MANDATORY_CONSTRAINTS.has(primary)) {
    diagnostics.push({ code: "C0902", where: { path: `${where}.PrimaryConstraintType` }, message: `Mandatory constraint "${primary}"` });
    return undefined;
  }
  if (primary === "As Late As Possible") return { kind: "as-late-as-possible" };
  return { kind: lookup(DATED_CONSTRAINTS, primary, "PrimaryConstraintType"), at: dateTime(required(element, "PrimaryConstraintDate", where)) };
}

function activityInput(element: XmlElement, where: string, context: ActivityContext, diagnostics: Diagnostic[]): ActivityInput {
  const id = required(element, "Id", where);
  const at = `${where} (${id})`;
  const status = required(element, "Status", at);
  const type = required(element, "Type", at);
  const actualStart = optionalDateTime(element, "ActualStartDate");
  const actualFinish = optionalDateTime(element, "ActualFinishDate");
  const need = (value: LocalDateTime | undefined, name: string) => {
    if (value === undefined) throw new Error(`${at}: ${status} without <${name}>`);
    return value;
  };
  const constraint = constraintOf(element, where, diagnostics);
  const common = {
    id,
    name: text(element, "Name") ?? "",
    wbs: context.wbsOf(objectIdAt(element, "WBSObjectId")),
    calendar: context.calendarIdOf(objectIdAt(element, "CalendarObjectId"), at),
    ...(constraint ? { constraint } : {}),
    predecessors: context.predecessorsOf(objectIdOf(element, at)),
    codes: children(element, "Code").map((code) => context.codeOf(code, at)),
  };

  const done = () => ({ status: "complete" as const, actualStart: need(actualStart, "ActualStartDate"), actualFinish: need(actualFinish, "ActualFinishDate") });

  switch (type) {
    case "Task Dependent":
    case "Resource Dependent": {
      const duration = minutesFromHours(text(element, "PlannedDuration"));
      const progress =
        status === "Not Started"
          ? { status: "not-started" as const }
          : status === "In Progress"
            ? { status: "in-progress" as const, actualStart: need(actualStart, "ActualStartDate"), remaining: minutesFromHours(text(element, "RemainingDuration")) }
            : status === "Completed"
              ? done()
              : unknownValue("Status", status);
      return { ...common, kind: "activity", duration, progress };
    }
    case "Start Milestone":
    case "Finish Milestone": {
      const edge = type === "Start Milestone" ? "start" : "finish";
      const actual = edge === "start" ? (actualStart ?? actualFinish) : (actualFinish ?? actualStart);
      const progress =
        status === "Not Started"
          ? { status: "not-started" as const }
          : status === "Completed"
            ? { status: "complete" as const, at: need(actual, edge === "start" ? "ActualStartDate" : "ActualFinishDate") }
            : unknownValue("milestone Status", status);
      return { ...common, kind: "milestone", edge, progress };
    }
    case "Level of Effort": {
      const progress =
        status === "Not Started"
          ? { status: "not-started" as const }
          : status === "In Progress"
            ? { status: "in-progress" as const, actualStart: need(actualStart, "ActualStartDate") }
            : status === "Completed"
              ? done()
              : unknownValue("Status", status);
      return { ...common, kind: "level-of-effort", progress };
    }
    case "WBS Summary":
      throw new Error(`${at} is a WBS Summary activity. OpenCPM rolls up every WBS node and has no such type.`);
    default:
      return unknownValue("activity Type", type);
  }
}

function recordOf(element: XmlElement, where: string): P6Activity {
  const limitations: RecordedLimitation[] = [];
  if (text(element, "Type") === "Resource Dependent") limitations.push("resource-dependent");
  if (text(element, "ExpectedFinishDate") !== undefined) limitations.push("expected-finish");
  if (text(element, "SuspendDate") !== undefined || text(element, "ResumeDate") !== undefined) limitations.push("suspend-resume");
  const stored: StoredDates = {};
  const keep = (key: keyof StoredDates, name: string) => {
    const value = optionalDateTime(element, name);
    if (value !== undefined) stored[key] = value;
  };
  keep("earlyStart", "EarlyStartDate");
  keep("earlyFinish", "EarlyFinishDate");
  keep("lateStart", "LateStartDate");
  keep("lateFinish", "LateFinishDate");
  return { objectId: objectIdOf(element, where), limitations, stored };
}

export function readP6Xml(xml: string): ReadResult {
  const original = parseXml(xml);
  const root = keepRead(original);
  const projects = children(root, "Project");
  const [project] = projects;
  if (!project || projects.length !== 1) throw new Error(`Expected one <Project>, found ${projects.length}`);
  const id = projectIdOf(project);
  const diagnostics: Diagnostic[] = [];

  const nextCalendarId = calendarIdMaker();
  const calendars = children(root, "Calendar").map((element, i) => ({
    element,
    objectId: objectIdOf(element, `Calendar[${i}]`),
    id: nextCalendarId(text(element, "Name") ?? ""),
  }));
  const calendarIdByObjectId = new Map(calendars.map((calendar) => [calendar.objectId, calendar.id]));
  const calendarIdOf = (objectId: P6ObjectId | undefined, where: string) => {
    const id = objectId === undefined ? undefined : calendarIdByObjectId.get(objectId);
    if (id === undefined) throw new Error(`${where}: unknown calendar ObjectId ${objectId}`);
    return id;
  };

  const separator = text(project, "WBSCodeSeparator") ?? ".";
  const wbsNodes: P6Wbs[] = children(project, "WBS").map((element, i) => {
    const where = `Project.WBS[${i}]`;
    const parent = objectIdAt(element, "ParentObjectId");
    const code = text(element, "Code");
    return {
      objectId: objectIdOf(element, where),
      ...(parent === undefined ? {} : { parent }),
      ...(code === undefined ? {} : { code }),
      name: text(element, "Name") ?? "",
      where: `${where}.Code`,
    };
  });
  const wbs = wbsPaths(wbsNodes, separator);
  diagnostics.push(...wbs.diagnostics);
  const projectWbs = objectIdAt(project, "WBSObjectId");
  const wbsOf = (objectId: P6ObjectId | undefined) => {
    if (objectId === undefined || objectId === projectWbs) return [];
    const path = wbs.paths.get(objectId);
    if (!path) throw new Error(`Unknown WBS ObjectId ${objectId}`);
    return path;
  };

  const codeTypes = new Map(children(root, "ActivityCodeType").map((type, i) => [objectIdOf(type, `ActivityCodeType[${i}]`), required(type, "Name", `ActivityCodeType[${i}]`)]));
  const codeValues = new Map(children(root, "ActivityCode").map((value, i) => [objectIdOf(value, `ActivityCode[${i}]`), required(value, "CodeValue", `ActivityCode[${i}]`)]));
  const codeOf = (code: XmlElement, where: string) => {
    const typeObjectId = objectIdAt(code, "TypeObjectId");
    const valueObjectId = objectIdAt(code, "ValueObjectId");
    const type = typeObjectId === undefined ? undefined : codeTypes.get(typeObjectId);
    const value = valueObjectId === undefined ? undefined : codeValues.get(valueObjectId);
    if (type === undefined || value === undefined) throw new Error(`${where}: activity code points at an unknown code type or value`);
    return { type, value };
  };

  const activityElements = children(project, "Activity");
  const idByObjectId = new Map(activityElements.map((element, i) => [objectIdOf(element, `Project.Activity[${i}]`), required(element, "Id", `Project.Activity[${i}]`)]));
  const predecessors = new Map<P6ObjectId, ActivityInput["predecessors"]>();
  children(project, "Relationship").forEach((relationship, i) => {
    const where = `Project.Relationship[${i}]`;
    const predecessorObjectId = objectIdAt(relationship, "PredecessorActivityObjectId");
    const successor = objectIdAt(relationship, "SuccessorActivityObjectId");
    const predecessor = predecessorObjectId === undefined ? undefined : idByObjectId.get(predecessorObjectId);
    if (predecessor === undefined || successor === undefined || !idByObjectId.has(successor)) throw new Error(`${where} links an activity outside this project`);
    const list = predecessors.get(successor) ?? [];
    list.push({ id: predecessor, type: lookup(RELATIONSHIP_TYPES, required(relationship, "Type", where), "relationship Type"), lag: minutesFromHours(text(relationship, "Lag")) });
    predecessors.set(successor, list);
  });
  const context: ActivityContext = { calendarIdOf, wbsOf, codeOf, predecessorsOf: (objectId) => predecessors.get(objectId) ?? [] };

  const read = activityElements.map((element, i) => {
    const where = `Project.Activity[${i}]`;
    return { input: activityInput(element, where, context, diagnostics), record: recordOf(element, where) };
  });
  if (diagnostics.length > 0) return { diagnostics };

  const where = "Project";
  const finishBy = optionalDateTime(project, "MustFinishByDate");
  const input: ScheduleInput = {
    project: {
      name: text(project, "Name") ?? "",
      id,
      start: dateTime(required(project, "PlannedStartDate", where)),
      dataDate: dateTime(required(project, "DataDate", where)),
      calendar: calendarIdOf(objectIdAt(project, "ActivityDefaultCalendarObjectId"), where),
      ...(finishBy ? { finishBy } : {}),
      options: optionsInput(project),
      wbsSeparator: separator,
    },
    calendars: calendars.map((calendar) => calendarInput(calendar.element, calendar.id)),
    wbs: wbsNodes.map((node) => ({ path: wbs.paths.get(node.objectId) ?? [], name: node.name })),
    activities: read.map((activity) => activity.input),
  };

  const { schedule, diagnostics: shapeDiagnostics } = readSchedule(input);
  if (!schedule) return { diagnostics: shapeDiagnostics };
  return {
    read: {
      schedule,
      activities: new Map(read.map((activity) => [activity.input.id, activity.record])),
      useExpectedFinishDates: text(project, "UseExpectedFinishDates") === "1",
      notRead: notRead(original),
    },
    diagnostics: [],
  };
}
