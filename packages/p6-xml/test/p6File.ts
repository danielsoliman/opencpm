import assert from "node:assert/strict";
import { importP6Xml, type P6Read } from "../src/read.ts";

export type Fields = Record<string, string | undefined>;

export const element = (name: string, fields: Fields, inner = "") =>
  `<${name}>${Object.entries(fields)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => (value === "" ? `<${key}/>` : `<${key}>${value}</${key}>`))
    .join("")}${inner}</${name}>`;

export const workTime = (start: string, finish: string) => `<WorkTime><Start>${start}</Start><Finish>${finish}</Finish></WorkTime>`;

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function calendar(objectId: string, name: string, options: { hoursPerDay?: string; day?: string; exceptions?: string; type?: string | null } = {}) {
  const week = DAYS.map((day, i) =>
    i < 5 ? `<StandardWorkHours><DayOfWeek>${day}</DayOfWeek>${options.day ?? workTime("08:00:00", "15:59:00")}</StandardWorkHours>` : `<StandardWorkHours><DayOfWeek>${day}</DayOfWeek><WorkTime/></StandardWorkHours>`,
  ).join("");
  return element(
    "Calendar",
    { HoursPerDay: options.hoursPerDay ?? "8.0", HoursPerMonth: "172.0", IsDefault: "0", Name: name, ObjectId: objectId, Type: options.type === null ? undefined : (options.type ?? "Global") },
    `<StandardWorkWeek>${week}</StandardWorkWeek><HolidayOrExceptions>${options.exceptions ?? ""}</HolidayOrExceptions>`,
  );
}

export const ACTIVITY_DEFAULTS: Fields = {
  ActualDuration: "0.0",
  AtCompletionDuration: "8.0",
  CalendarObjectId: "5",
  DurationType: "Fixed Duration and Units/Time",
  PlannedDuration: "8.0",
  PrimaryConstraintType: "",
  RemainingDuration: "8.0",
  SecondaryConstraintType: "",
  Status: "Not Started",
  Type: "Task Dependent",
  WBSObjectId: "100",
};

export let nextObjectId = 1000;
export function activity(id: string, fields: Fields = {}, inner = "") {
  return element("Activity", { ...ACTIVITY_DEFAULTS, Id: id, Name: `Activity ${id}`, ObjectId: String(nextObjectId++), ...fields }, inner);
}

export const relationship = (predecessorObjectId: number, successorObjectId: number, type: string, lag = "0.0", projects: { predecessor?: string; successor?: string } = {}) =>
  element("Relationship", {
    Lag: lag,
    ObjectId: `9${predecessorObjectId}${successorObjectId}`,
    PredecessorActivityObjectId: String(predecessorObjectId),
    PredecessorProjectObjectId: projects.predecessor ?? "888",
    SuccessorActivityObjectId: String(successorObjectId),
    SuccessorProjectObjectId: projects.successor ?? "888",
    Type: type,
  });

export const wbs = (objectId: string, code: string | undefined, name: string, parent?: string, sequenceNumber: string | null = "1") =>
  element("WBS", { Code: code, Name: name, ObjectId: objectId, ParentObjectId: parent, ProjectObjectId: "888", SequenceNumber: sequenceNumber ?? undefined });

export const PROJECT_DEFAULTS: Fields = {
  ActivityDefaultCalendarObjectId: "5",
  CalculateFloatBasedOnFinishDate: "1",
  ComputeTotalFloatType: "Finish Float = Late Finish - Early Finish",
  CriticalActivityFloatLimit: "80.0",
  CriticalActivityPathType: "Critical Float",
  DataDate: "2027-03-01T00:00:00",
  Id: "7001",
  MakeOpenEndedActivitiesCritical: "1",
  Name: "Clinic Addition",
  ObjectId: "888",
  OutOfSequenceScheduleType: "Progress Override",
  PlannedStartDate: "2027-01-04T00:00:00",
  RelationshipLagCalendar: "Predecessor Activity Calendar",
  StartToStartLagCalculationType: "1",
  UseExpectedFinishDates: "1",
  WBSObjectId: "99",
};

export function p6(body: { project?: Fields; calendars?: string; inside?: string; codes?: string }) {
  return `<?xml version="1.0" encoding="UTF-8"?><APIBusinessObjects xmlns="http://xmlns.oracle.com/Primavera/P6/V18.8.1/API/BusinessObjects" xmlSource="OPC">
  <ProjectList><Project ObjectId="888"><Id>7001</Id><Name><![CDATA[Clinic Addition]]></Name></Project></ProjectList>
  <Currency><DecimalPlaces>2</DecimalPlaces><Symbol>$</Symbol></Currency>
  ${body.codes ?? ""}
  ${body.calendars ?? calendar("5", "5x8, with holidays")}
  ${element("Project", { ...PROJECT_DEFAULTS, ...body.project }, body.inside ?? `${wbs("100", "SITE", "Sitework")}${activity("A1000")}`)}
</APIBusinessObjects>`;
}

export function read(xml: string): P6Read {
  const result = importP6Xml(xml);
  assert.deepEqual(result.diagnostics, []);
  assert.ok(result.read);
  return result.read;
}

export const scheduleOf = (xml: string) => read(xml).schedule;
