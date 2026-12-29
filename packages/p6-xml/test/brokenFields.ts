import type { Diagnostic } from "@opencpm/lang";
import type { ReadPath } from "../src/fields.ts";
import { parseXml, type XmlElement } from "../src/read.ts";
import { activity, calendar, element, p6, relationship, wbs, workTime, type Fields } from "./p6File.ts";

export type Outcome = "loads" | Diagnostic["code"];

export const BREAKS = [
  { how: "left out", value: undefined },
  { how: "banana", value: "banana" },
  { how: "-1", value: "-1" },
  { how: "300 characters", value: "x".repeat(300) },
  { how: "a date with a time zone", value: "2027-03-01T00:00:00Z" },
  { how: "February 30", value: "2027-02-30T08:00:00" },
] as const;

export type Break = (typeof BREAKS)[number];

type OnePerEntry<List extends readonly unknown[], Entry> = { readonly [Position in keyof List]: Entry };

const exceptions = `<HolidayOrException><Date>2027-03-06T00:00:00</Date>${workTime("07:00:00", "14:59:00")}</HolidayOrException>`;

const topCodes = (value: Fields) =>
  element("ActivityCodeType", { ObjectId: "71", Name: "Phase", Scope: "Global", Length: "5", IsSecureCode: "1", SequenceNumber: "1" }) +
  element("ActivityCode", { ObjectId: "710", CodeTypeObjectId: "71", CodeValue: "N", Description: "North", SequenceNumber: "10", Color: "#9999ff", ...value }) +
  element("ActivityCode", { ObjectId: "711", CodeTypeObjectId: "71", CodeValue: "S", Description: "South", SequenceNumber: "20", Color: "#9999ff" });

const projectCodes = (value: Fields) =>
  element("ActivityCodeType", { ObjectId: "82", Name: "Area", Scope: "Project", Length: "5", IsSecureCode: "0", SequenceNumber: "2" }) +
  element("ActivityCode", { ObjectId: "820", CodeTypeObjectId: "82", CodeValue: "E", Description: "East", SequenceNumber: "10", Color: "#ff9999", ...value }) +
  element("ActivityCode", { ObjectId: "821", CodeTypeObjectId: "82", CodeValue: "W", Description: "West", SequenceNumber: "20", Color: "#ff9999" });

const assigned = (typeObjectId: string, valueObjectId: string) => element("Code", { TypeObjectId: typeObjectId, ValueObjectId: valueObjectId });

const inProgress = (fields: Fields) =>
  activity(
    "A1",
    {
      ObjectId: "1",
      Status: "In Progress",
      AtCompletionDuration: "168.0",
      ActualStartDate: "2027-02-01T08:00:00",
      EarlyStartDate: "2027-03-01T08:00:00",
      EarlyFinishDate: "2027-03-01T16:00:00",
      LateStartDate: "2027-03-08T08:00:00",
      LateFinishDate: "2027-03-08T16:00:00",
      RemainingEarlyStartDate: "2027-03-01T08:00:00",
      RemainingEarlyFinishDate: "2027-03-01T16:00:00",
      RemainingLateStartDate: "2027-03-08T08:00:00",
      RemainingLateFinishDate: "2027-03-08T16:00:00",
      PrimaryConstraintType: "Start On or After",
      PrimaryConstraintDate: "2027-02-01T08:00:00",
      SuspendDate: "2027-02-08T08:00:00",
      ...fields,
    },
    assigned("71", "710") + assigned("82", "820"),
  );

const completed = activity("A2", {
  ObjectId: "2",
  Status: "Completed",
  WBSObjectId: "99",
  CalendarObjectId: "6",
  ActualStartDate: "2027-01-05T08:00:00",
  ActualFinishDate: "2027-01-08T16:00:00",
  ExpectedFinishDate: "2027-01-08T16:00:00",
  ResumeDate: "2027-01-07T08:00:00",
});

const OPTIONS_IN_THE_BLOCK = {
  OutOfSequenceScheduleType: "Progress Override",
  CriticalActivityPathType: "Critical Float",
  RelationshipLagCalendar: "Predecessor Activity Calendar",
  StartToStartLagCalculationType: "1",
  ComputeTotalFloatType: "Finish Float = Late Finish - Early Finish",
  MakeOpenEndedActivitiesCritical: "1",
  UseExpectedFinishDates: "1",
} satisfies Fields;

const LEFT_OUT_OF_THE_PROJECT: Fields = Object.fromEntries(Object.keys(OPTIONS_IN_THE_BLOCK).map((name) => [name, undefined]));

function everyPlace({ project = {}, block = "", first = {}, topValue = {}, projectValue = {} }: { project?: Fields; block?: string; first?: Fields; topValue?: Fields; projectValue?: Fields }): XmlElement {
  return parseXml(
    p6({
      project: { MustFinishByDate: "2027-12-31T16:00:00", WBSCodeSeparator: "/", ...project },
      codes: topCodes(topValue),
      calendars: calendar("5", "Five day", { exceptions }),
      inside: [
        block,
        calendar("6", "Crew five day", { type: "Project", exceptions }),
        projectCodes(projectValue),
        wbs("100", "SITE", "Sitework"),
        wbs("101", "UTIL", "Utilities", "100"),
        inProgress(first),
        completed,
        relationship(1, 2, "Start to Start"),
      ].join(""),
    }),
  );
}

export type Unbroken = { readonly what: string; readonly root: XmlElement; readonly outcome: Outcome };

export const UNBROKEN: readonly Unbroken[] = [
  { what: "the schedule options directly under the project", root: everyPlace({}), outcome: "loads" },
  { what: "the schedule options inside ScheduleOptions", root: everyPlace({ project: LEFT_OUT_OF_THE_PROJECT, block: element("ScheduleOptions", OPTIONS_IN_THE_BLOCK) }), outcome: "loads" },
  { what: "a secondary constraint", root: everyPlace({ first: { SecondaryConstraintType: "Finish On or Before" } }), outcome: "C0901" },
  {
    what: "a primary and a secondary constraint on a level of effort",
    root: everyPlace({ first: { Type: "Level of Effort", SecondaryConstraintType: "Finish On or Before", SecondaryConstraintDate: "2027-04-05T16:00:00" } }),
    outcome: "loads",
  },
  { what: "a value under another value, at the top of the file", root: everyPlace({ topValue: { ParentObjectId: "711" } }), outcome: "C0802" },
  { what: "a value under another value, inside the project", root: everyPlace({ projectValue: { ParentObjectId: "821" } }), outcome: "C0802" },
];

type ChildPositions = readonly number[];

function firstFilledIn(element: XmlElement, [name, ...below]: readonly string[]): ChildPositions | undefined {
  for (const [position, child] of element.children.entries()) {
    if (child.name !== name) continue;
    const deeper = below.length === 0 ? (child.text === "" ? undefined : []) : firstFilledIn(child, below);
    if (deeper) return [position, ...deeper];
  }
  return undefined;
}

export function withValueAt(element: XmlElement, [position, ...deeper]: ChildPositions, value: Break["value"]): XmlElement {
  if (position === undefined) return { ...element, text: value ?? "" };
  return {
    ...element,
    children: element.children.flatMap((child, i) => {
      if (i !== position) return [child];
      return deeper.length === 0 && value === undefined ? [] : [withValueAt(child, deeper, value)];
    }),
  };
}

export function firstFileWith(place: ReadPath): { root: XmlElement; at: ChildPositions } {
  for (const { root } of UNBROKEN) {
    const at = firstFilledIn(root, place.split("/"));
    if (at) return { root, at };
  }
  throw new Error(`No made-up file fills in ${place}`);
}

export const printed = ({ name, text, children }: XmlElement): string => `<${name}>${text}${children.map(printed).join("")}</${name}>`;

export const OUTCOMES: Readonly<Record<ReadPath, OnePerEntry<typeof BREAKS, Outcome>>> = {
  "Project/Id": ["C0802", "loads", "loads", "C0802", "loads", "loads"],
  "Project/Name": ["loads", "loads", "loads", "loads", "loads", "loads"],
  "Project/PlannedStartDate": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0801"],
  "Project/DataDate": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0801"],
  "Project/MustFinishByDate": ["loads", "C0802", "C0802", "C0802", "C0802", "C0801"],
  "Project/ActivityDefaultCalendarObjectId": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/WBSObjectId": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/WBSCodeSeparator": ["loads", "C0801", "C0801", "C0801", "C0801", "C0801"],
  "Project/OutOfSequenceScheduleType": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/RelationshipLagCalendar": ["loads", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/StartToStartLagCalculationType": ["loads", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/ComputeTotalFloatType": ["loads", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/CriticalActivityPathType": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/CriticalActivityFloatLimit": ["loads", "C0801", "C0801", "C0801", "C0801", "C0801"],
  "Project/MakeOpenEndedActivitiesCritical": ["loads", "loads", "loads", "loads", "loads", "loads"],
  "Project/UseExpectedFinishDates": ["loads", "loads", "loads", "loads", "loads", "loads"],
  "Project/WBS/ObjectId": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/WBS/ParentObjectId": ["loads", "loads", "loads", "loads", "loads", "loads"],
  "Project/WBS/Code": ["loads", "loads", "loads", "C0801", "loads", "loads"],
  "Project/WBS/Name": ["loads", "loads", "loads", "loads", "loads", "loads"],
  "Project/WBS/SequenceNumber": ["loads", "C0801", "loads", "C0801", "C0801", "C0801"],
  "Project/Activity/ObjectId": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/Activity/Id": ["C0802", "loads", "C0801", "C0801", "C0801", "C0801"],
  "Project/Activity/Name": ["loads", "loads", "loads", "loads", "loads", "loads"],
  "Project/Activity/Type": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/Activity/Status": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/Activity/WBSObjectId": ["loads", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/Activity/CalendarObjectId": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/Activity/PlannedDuration": ["C0801", "C0801", "C0801", "C0801", "C0801", "C0801"],
  "Project/Activity/RemainingDuration": ["C0801", "C0801", "C0801", "C0801", "C0801", "C0801"],
  "Project/Activity/AtCompletionDuration": ["loads", "loads", "loads", "loads", "loads", "loads"],
  "Project/Activity/ActualStartDate": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0801"],
  "Project/Activity/ActualFinishDate": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0801"],
  "Project/Activity/EarlyStartDate": ["loads", "C0802", "C0802", "C0802", "C0802", "loads"],
  "Project/Activity/EarlyFinishDate": ["loads", "C0802", "C0802", "C0802", "C0802", "loads"],
  "Project/Activity/LateStartDate": ["loads", "C0802", "C0802", "C0802", "C0802", "loads"],
  "Project/Activity/LateFinishDate": ["loads", "C0802", "C0802", "C0802", "C0802", "loads"],
  "Project/Activity/RemainingEarlyStartDate": ["loads", "C0802", "C0802", "C0802", "C0802", "loads"],
  "Project/Activity/RemainingEarlyFinishDate": ["loads", "C0802", "C0802", "C0802", "C0802", "loads"],
  "Project/Activity/RemainingLateStartDate": ["loads", "C0802", "C0802", "C0802", "C0802", "loads"],
  "Project/Activity/RemainingLateFinishDate": ["loads", "C0802", "C0802", "C0802", "C0802", "loads"],
  "Project/Activity/PrimaryConstraintType": ["loads", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/Activity/PrimaryConstraintDate": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0801"],
  "Project/Activity/SecondaryConstraintType": ["loads", "C0901", "C0901", "C0901", "C0901", "C0901"],
  "Project/Activity/SecondaryConstraintDate": ["loads", "C0802", "C0802", "C0802", "C0802", "C0801"],
  "Project/Activity/ExpectedFinishDate": ["loads", "C0802", "C0802", "C0802", "C0802", "C0801"],
  "Project/Activity/SuspendDate": ["loads", "loads", "loads", "loads", "loads", "loads"],
  "Project/Activity/ResumeDate": ["loads", "loads", "loads", "loads", "loads", "loads"],
  "Project/Activity/Code/TypeObjectId": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/Activity/Code/ValueObjectId": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/Relationship/PredecessorActivityObjectId": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/Relationship/SuccessorActivityObjectId": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/Relationship/Type": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/Relationship/Lag": ["C0801", "C0801", "loads", "C0801", "C0801", "C0801"],
  "Calendar/ObjectId": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Calendar/Name": ["loads", "loads", "loads", "C0801", "loads", "loads"],
  "Calendar/HoursPerDay": ["C0802", "C0801", "C0801", "C0801", "C0801", "C0801"],
  "Calendar/Type": ["loads", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Calendar/StandardWorkWeek/StandardWorkHours/DayOfWeek": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Calendar/StandardWorkWeek/StandardWorkHours/WorkTime/Start": ["loads", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Calendar/StandardWorkWeek/StandardWorkHours/WorkTime/Finish": ["loads", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Calendar/HolidayOrExceptions/HolidayOrException/Date": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0801"],
  "Calendar/HolidayOrExceptions/HolidayOrException/WorkTime/Start": ["loads", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Calendar/HolidayOrExceptions/HolidayOrException/WorkTime/Finish": ["loads", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "ActivityCodeType/ObjectId": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "ActivityCodeType/Name": ["C0802", "loads", "loads", "C0801", "loads", "loads"],
  "ActivityCodeType/Scope": ["loads", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "ActivityCodeType/Length": ["loads", "C0801", "C0801", "C0801", "C0801", "C0801"],
  "ActivityCodeType/IsSecureCode": ["loads", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "ActivityCodeType/SequenceNumber": ["C0516", "C0801", "loads", "C0801", "C0801", "C0801"],
  "ActivityCode/ObjectId": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "ActivityCode/CodeTypeObjectId": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "ActivityCode/CodeValue": ["C0802", "C0513", "loads", "C0801", "C0513", "C0513"],
  "ActivityCode/Description": ["loads", "loads", "loads", "C0801", "loads", "loads"],
  "ActivityCode/SequenceNumber": ["C0516", "C0801", "loads", "C0801", "C0801", "C0801"],
  "ActivityCode/Color": ["loads", "C0801", "C0801", "C0801", "C0801", "C0801"],
  "ActivityCode/ParentObjectId": ["loads", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/Calendar/ObjectId": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/Calendar/Name": ["loads", "loads", "loads", "C0801", "loads", "loads"],
  "Project/Calendar/HoursPerDay": ["C0802", "C0801", "C0801", "C0801", "C0801", "C0801"],
  "Project/Calendar/Type": ["loads", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/Calendar/StandardWorkWeek/StandardWorkHours/DayOfWeek": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/Calendar/StandardWorkWeek/StandardWorkHours/WorkTime/Start": ["loads", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/Calendar/StandardWorkWeek/StandardWorkHours/WorkTime/Finish": ["loads", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/Calendar/HolidayOrExceptions/HolidayOrException/Date": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0801"],
  "Project/Calendar/HolidayOrExceptions/HolidayOrException/WorkTime/Start": ["loads", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/Calendar/HolidayOrExceptions/HolidayOrException/WorkTime/Finish": ["loads", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/ActivityCodeType/ObjectId": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/ActivityCodeType/Name": ["C0802", "loads", "loads", "C0801", "loads", "loads"],
  "Project/ActivityCodeType/Scope": ["loads", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/ActivityCodeType/Length": ["loads", "C0801", "C0801", "C0801", "C0801", "C0801"],
  "Project/ActivityCodeType/IsSecureCode": ["loads", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/ActivityCodeType/SequenceNumber": ["C0516", "C0801", "loads", "C0801", "C0801", "C0801"],
  "Project/ActivityCode/ObjectId": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/ActivityCode/CodeTypeObjectId": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/ActivityCode/CodeValue": ["C0802", "C0513", "loads", "C0801", "C0513", "C0513"],
  "Project/ActivityCode/Description": ["loads", "loads", "loads", "C0801", "loads", "loads"],
  "Project/ActivityCode/SequenceNumber": ["C0516", "C0801", "loads", "C0801", "C0801", "C0801"],
  "Project/ActivityCode/Color": ["loads", "C0801", "C0801", "C0801", "C0801", "C0801"],
  "Project/ActivityCode/ParentObjectId": ["loads", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/ScheduleOptions/OutOfSequenceScheduleType": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/ScheduleOptions/CriticalActivityPathType": ["C0802", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/ScheduleOptions/RelationshipLagCalendar": ["loads", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/ScheduleOptions/StartToStartLagCalculationType": ["loads", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/ScheduleOptions/ComputeTotalFloatType": ["loads", "C0802", "C0802", "C0802", "C0802", "C0802"],
  "Project/ScheduleOptions/MakeOpenEndedActivitiesCritical": ["loads", "loads", "loads", "loads", "loads", "loads"],
  "Project/ScheduleOptions/UseExpectedFinishDates": ["loads", "loads", "loads", "loads", "loads", "loads"],
};

export const NEVER_STOP_AN_IMPORT: readonly ReadPath[] = [
  "Project/Name",
  "Project/MakeOpenEndedActivitiesCritical",
  "Project/UseExpectedFinishDates",
  "Project/WBS/ParentObjectId",
  "Project/WBS/Name",
  "Project/Activity/Name",
  "Project/Activity/AtCompletionDuration",
  "Project/Activity/SuspendDate",
  "Project/Activity/ResumeDate",
  "Project/ScheduleOptions/MakeOpenEndedActivitiesCritical",
  "Project/ScheduleOptions/UseExpectedFinishDates",
];
