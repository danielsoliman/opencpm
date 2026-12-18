import type { XmlElement } from "./read.ts";

const P6_XML = "Delay Brief lib/schedule/core/p6-xml.ts";
const WORK_TIME = "Delay Brief lib/schedule/core/schedule-calendar-work-time.ts";
const XSD = "P6 API schema p6apibo.xsd (Delay Brief reads no activity codes)";
const IN_PROJECT = "P6 API schema p6apibo.xsd, ProjectType";
const CALENDAR_TYPE = "P6 API schema p6apibo.xsd:2232-2240";
const WBS_TYPE = "P6 API schema p6apibo.xsd, WBSType";
const CODE_TYPE = "P6 API schema p6apibo.xsd:708-735, ActivityCodeTypeType";
const CODE_VALUE = "P6 API schema p6apibo.xsd:557-607, ActivityCodeType";
const CLOUD_EXPORT = "a Primavera Cloud V18.8.1 export in the sample set, ScheduleOptions inside Project (V16.1's schema has the block only at the top level, p6apibo.xsd:110)";

export const READ_FIELDS = {
  "Project/Id": `${P6_XML}:119`,
  "Project/Name": `${P6_XML}:120`,
  "Project/PlannedStartDate": `${P6_XML}:128`,
  "Project/DataDate": `${P6_XML}:125`,
  "Project/MustFinishByDate": `${P6_XML}:127`,
  "Project/ActivityDefaultCalendarObjectId": `${P6_XML}:121`,
  "Project/WBSObjectId": `${P6_XML}:878 (the project's own WBS node)`,
  "Project/WBSCodeSeparator": `${P6_XML}:253`,
  "Project/OutOfSequenceScheduleType": `${P6_XML}:159`,
  "Project/RelationshipLagCalendar": `${P6_XML}:184`,
  "Project/StartToStartLagCalculationType": `${P6_XML}:160`,
  "Project/ComputeTotalFloatType": `${P6_XML}:218`,
  "Project/CriticalActivityPathType": `${P6_XML}:217`,
  "Project/CriticalActivityFloatLimit": `${P6_XML}:197`,
  "Project/MakeOpenEndedActivitiesCritical": `${P6_XML}:162`,
  "Project/UseExpectedFinishDates": `${P6_XML}:163`,

  "Project/WBS/ObjectId": `${P6_XML}:853`,
  "Project/WBS/ParentObjectId": `${P6_XML}:859`,
  "Project/WBS/Code": `${P6_XML}:861`,
  "Project/WBS/Name": `${P6_XML}:854`,
  "Project/WBS/SequenceNumber": WBS_TYPE,

  "Project/Activity/ObjectId": `${P6_XML}:270`,
  "Project/Activity/Id": `${P6_XML}:269`,
  "Project/Activity/Name": `${P6_XML}:549`,
  "Project/Activity/Type": `${P6_XML}:505`,
  "Project/Activity/Status": `${P6_XML}:480`,
  "Project/Activity/WBSObjectId": `${P6_XML}:478`,
  "Project/Activity/CalendarObjectId": `${P6_XML}:468`,
  "Project/Activity/PlannedDuration": `${P6_XML}:532`,
  "Project/Activity/RemainingDuration": `${P6_XML}:536`,
  "Project/Activity/ActualStartDate": `${P6_XML}:449`,
  "Project/Activity/ActualFinishDate": `${P6_XML}:450`,
  "Project/Activity/EarlyStartDate": `${P6_XML}:1520`,
  "Project/Activity/EarlyFinishDate": `${P6_XML}:1521`,
  "Project/Activity/LateStartDate": `${P6_XML}:458`,
  "Project/Activity/LateFinishDate": `${P6_XML}:459`,
  "Project/Activity/RemainingEarlyStartDate": `${P6_XML}:1520`,
  "Project/Activity/RemainingEarlyFinishDate": `${P6_XML}:1521`,
  "Project/Activity/RemainingLateStartDate": `${P6_XML}:458`,
  "Project/Activity/RemainingLateFinishDate": `${P6_XML}:459`,
  "Project/Activity/PrimaryConstraintType": `${P6_XML}:576`,
  "Project/Activity/PrimaryConstraintDate": `${P6_XML}:463`,
  "Project/Activity/SecondaryConstraintType": `${P6_XML}:578`,
  "Project/Activity/SecondaryConstraintDate": `${P6_XML}:464`,
  "Project/Activity/ExpectedFinishDate": `${P6_XML}:453`,
  "Project/Activity/SuspendDate": `${P6_XML}:451`,
  "Project/Activity/ResumeDate": `${P6_XML}:452`,
  "Project/Activity/Code/TypeObjectId": XSD,
  "Project/Activity/Code/ValueObjectId": XSD,

  "Project/Relationship/PredecessorActivityObjectId": `${P6_XML}:773`,
  "Project/Relationship/SuccessorActivityObjectId": `${P6_XML}:774`,
  "Project/Relationship/Type": `${P6_XML}:817`,
  "Project/Relationship/Lag": `${P6_XML}:801`,

  "Calendar/ObjectId": `${WORK_TIME}:66`,
  "Calendar/Name": `${WORK_TIME}:73`,
  "Calendar/HoursPerDay": `${WORK_TIME}:77`,
  "Calendar/Type": CALENDAR_TYPE,
  "Calendar/StandardWorkWeek/StandardWorkHours/DayOfWeek": `${WORK_TIME}:93`,
  "Calendar/StandardWorkWeek/StandardWorkHours/WorkTime/Start": `${WORK_TIME}:95`,
  "Calendar/StandardWorkWeek/StandardWorkHours/WorkTime/Finish": `${WORK_TIME}:96, finish inclusive at :1052`,
  "Calendar/HolidayOrExceptions/HolidayOrException/Date": `${WORK_TIME}:117`,
  "Calendar/HolidayOrExceptions/HolidayOrException/WorkTime/Start": `${WORK_TIME}:146`,
  "Calendar/HolidayOrExceptions/HolidayOrException/WorkTime/Finish": `${WORK_TIME}:147`,

  "ActivityCodeType/ObjectId": XSD,
  "ActivityCodeType/Name": XSD,
  "ActivityCodeType/Scope": CODE_TYPE,
  "ActivityCodeType/Length": CODE_TYPE,
  "ActivityCodeType/IsSecureCode": CODE_TYPE,
  "ActivityCodeType/SequenceNumber": CODE_TYPE,
  "ActivityCode/ObjectId": XSD,
  "ActivityCode/CodeTypeObjectId": CODE_VALUE,
  "ActivityCode/CodeValue": XSD,
  "ActivityCode/Description": CODE_VALUE,
  "ActivityCode/SequenceNumber": CODE_VALUE,
  "ActivityCode/Color": CODE_VALUE,
  "ActivityCode/ParentObjectId": `${CODE_VALUE} (read to refuse a value under another value)`,

  "Project/Calendar/ObjectId": `${IN_PROJECT}:4626`,
  "Project/Calendar/Name": `${IN_PROJECT}:4626`,
  "Project/Calendar/HoursPerDay": `${IN_PROJECT}:4626`,
  "Project/Calendar/Type": CALENDAR_TYPE,
  "Project/Calendar/StandardWorkWeek/StandardWorkHours/DayOfWeek": `${IN_PROJECT}:4626`,
  "Project/Calendar/StandardWorkWeek/StandardWorkHours/WorkTime/Start": `${IN_PROJECT}:4626`,
  "Project/Calendar/StandardWorkWeek/StandardWorkHours/WorkTime/Finish": `${IN_PROJECT}:4626`,
  "Project/Calendar/HolidayOrExceptions/HolidayOrException/Date": `${IN_PROJECT}:4626`,
  "Project/Calendar/HolidayOrExceptions/HolidayOrException/WorkTime/Start": `${IN_PROJECT}:4626`,
  "Project/Calendar/HolidayOrExceptions/HolidayOrException/WorkTime/Finish": `${IN_PROJECT}:4626`,
  "Project/ActivityCodeType/ObjectId": `${IN_PROJECT}:4636`,
  "Project/ActivityCodeType/Name": `${IN_PROJECT}:4636`,
  "Project/ActivityCodeType/Scope": `${IN_PROJECT}:4636`,
  "Project/ActivityCodeType/Length": `${IN_PROJECT}:4636`,
  "Project/ActivityCodeType/IsSecureCode": `${IN_PROJECT}:4636`,
  "Project/ActivityCodeType/SequenceNumber": `${IN_PROJECT}:4636`,
  "Project/ActivityCode/ObjectId": `${IN_PROJECT}:4637`,
  "Project/ActivityCode/CodeTypeObjectId": `${IN_PROJECT}:4637`,
  "Project/ActivityCode/CodeValue": `${IN_PROJECT}:4637`,
  "Project/ActivityCode/Description": `${IN_PROJECT}:4637`,
  "Project/ActivityCode/SequenceNumber": `${IN_PROJECT}:4637`,
  "Project/ActivityCode/Color": `${IN_PROJECT}:4637`,
  "Project/ActivityCode/ParentObjectId": `${IN_PROJECT}:4637 (read to refuse a value under another value)`,

  "Project/ScheduleOptions/OutOfSequenceScheduleType": `${CLOUD_EXPORT}:347824`,
  "Project/ScheduleOptions/CriticalActivityPathType": `${CLOUD_EXPORT}:347812`,
  "Project/ScheduleOptions/RelationshipLagCalendar": `${CLOUD_EXPORT}:347829`,
  "Project/ScheduleOptions/StartToStartLagCalculationType": `${CLOUD_EXPORT}:347831`,
  "Project/ScheduleOptions/ComputeTotalFloatType": `${CLOUD_EXPORT}:347810`,
  "Project/ScheduleOptions/MakeOpenEndedActivitiesCritical": `${CLOUD_EXPORT}:347818`,
  "Project/ScheduleOptions/UseExpectedFinishDates": `${CLOUD_EXPORT}:347832`,
} as const satisfies Record<string, string>;

export type ReadPath = keyof typeof READ_FIELDS;

const keptPaths: ReadonlySet<string> = new Set(
  Object.keys(READ_FIELDS).flatMap((path) => {
    const parts = path.split("/");
    return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
  }),
);

export const isKept = (path: string) => keptPaths.has(path);

const childPath = (parent: string, name: string) => (parent === "" ? name : `${parent}/${name}`);

export function keepRead(element: XmlElement, path = ""): XmlElement {
  return {
    ...element,
    children: element.children.flatMap((child) => {
      const p = childPath(path, child.name);
      return isKept(p) ? [keepRead(child, p)] : [];
    }),
  };
}

/** How many of each P6 XML element the import didn't bring in, by the element's path, such as `Project/Activity/PlannedLaborCost`. One activity's planned cost counts as one. */
export type NotRead = Record<string, number>;

export function notRead(root: XmlElement): NotRead {
  const counts = new Map<string, number>();
  const visit = (element: XmlElement, path: string) => {
    for (const child of element.children) {
      const p = childPath(path, child.name);
      if (isKept(p)) visit(child, p);
      else counts.set(p, (counts.get(p) ?? 0) + 1);
    }
  };
  visit(root, "");
  return Object.fromEntries([...counts].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

export function elementPaths(root: XmlElement): Set<string> {
  const paths = new Set<string>();
  const visit = (element: XmlElement, path: string) => {
    for (const child of element.children) {
      const p = childPath(path, child.name);
      paths.add(p);
      visit(child, p);
    }
  };
  visit(root, "");
  return paths;
}
