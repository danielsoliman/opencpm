import type { ErrorCode } from "@opencpm/lang";
import { activity, calendar, element, p6, PROJECT_DEFAULTS, relationship, wbs, workTime, type Fields } from "./p6File.ts";

type ProjectDate = "Planned Start" | "Data Date" | "Must Finish By";

type Option =
  | "Define critical activities as"
  | "When scheduling progressed activities use"
  | "Calendar for scheduling Relationship Lag"
  | "Calculate Start-to-Start lag from"
  | "Compute Total Float As";

type NeededOption = "Define critical activities as" | "When scheduling progressed activities use";

type FileMessage =
  | "1 cut off"
  | "1 a character XML doesn't allow"
  | "1 a DOCTYPE definition OpenCPM can't read"
  | "1 the XML parser's own error"
  | "1 relationships but no activities"
  | "2 two root elements"
  | "3 no project"
  | "4 two projects";

type ProjectMessage =
  | "12 no Project ID"
  | "12 no Project ID or name"
  | "13 a Project ID that's too long"
  | "13 a Project ID on two lines"
  | `14 no ${"Planned Start" | "Data Date"}`
  | `15 ${ProjectDate} not as P6 writes it`
  | `15 ${ProjectDate} on February 30`
  | "19 a bad WBS code separator"
  | `20 an unknown setting for ${Option}`
  | "20 an unknown setting inside ScheduleOptions"
  | `21 no setting for ${NeededOption}`
  | "21 no setting, with a ScheduleOptions block"
  | "22 a float limit that isn't a number"
  | "22 a float limit that's infinite once it's in minutes"
  | "22 a float limit below zero"
  | "22 a float limit that's too large";

type WorkPeriodHolder = "in the work week" | "in an exception";

type CalendarMessage =
  | "16 no default calendar"
  | "17 a default calendar that isn't in the file"
  | "18 a default calendar that's a Resource calendar"
  | "18 a default calendar that's a Resource calendar with no name"
  | "31 a calendar with no ObjectId"
  | "31 a Resource calendar with no ObjectId"
  | "31 a calendar with no name or ObjectId"
  | "32 a calendar name that's too long"
  | "33 an unknown calendar type"
  | "34 no Hours per Day"
  | "34 no Hours per Day, on a calendar inside the project with no name"
  | "35 Hours per Day that isn't a number"
  | `36 Hours per Day ${"under 1" | "over 24" | "off the half hour"}`
  | "36 Hours per Day out of range, after a Resource calendar"
  | "37 a work week day with no name"
  | "38 an unknown day"
  | "39 an exception with no date"
  | "39 an exception with no date, in a second list of exceptions"
  | "40 an exception date not as P6 writes it"
  | "40 an exception date on February 30"
  | `41 a ${"start" | "finish"} not as P6 writes it, ${WorkPeriodHolder}`
  | `42 a start ${"off the half hour" | "past the end of the day"}, ${WorkPeriodHolder}`
  | "42 a start off the half hour, after an empty work period"
  | `43 a finish ${"off the half hour" | "past the end of the day"}, ${WorkPeriodHolder}`;

type WbsMessage =
  | "23 a WBS with no ObjectId"
  | "23 a WBS with a code and no name or ObjectId"
  | "23 a WBS with no code, name or ObjectId"
  | "24 a WBS under itself"
  | "24 a WBS with no name, under itself"
  | "25 a WBS code with a . in it"
  | "26 a WBS code with the project's separator in it"
  | "27 a WBS code that's too long"
  | "27 a WBS code that's too long, on a WBS with no name"
  | "27 a WBS code that's too long, with two WBS and three activities under it"
  | "28 a reserved WBS code"
  | "9 a WBS sequence number that isn't whole"
  | "29 a WBS sequence number that isn't a number"
  | "29 a WBS sequence number that's too large"
  | "29 a bad sequence number under a WBS with no code"
  | "29 a bad sequence number on a WBS with no code or name"
  | "29 a bad sequence number, with the project's own separator"
  | "30 two WBS with one code"
  | "30 two WBS with one code and one name"
  | "30 two WBS with one code, one with no name"
  | "30 two WBS with one code, under one with no code"
  | "30 two WBS with one code, each with a child of one code";

type CodeMessage =
  | "44 an activity code with no ObjectId"
  | "44 an activity code with no name or ObjectId"
  | "45 an activity code with no name"
  | "46 an activity code name that's too long"
  | "46 an activity code name that's too long, used by three activities"
  | "47 an unknown scope"
  | "47 an unknown scope, on a code whose name is only spaces"
  | `48 a maximum length that's ${"0" | "over 60" | "not whole" | "not a number"}`
  | "49 an unknown Secure Code"
  | `50 an activity code's sequence number that ${"isn't a number" | "isn't whole" | "is too large"}`
  | "51 two activity codes with one name, one Global and one Project"
  | "51 two activity codes with one name, the project's own first in the file"
  | "51 two activity codes with one name, one Global and one with no scope"
  | "51 two activity codes with one name and one scope"
  | "52 activity codes with and without a sequence number"
  | "52 activity codes with and without a sequence number, the numbered one with a name that's only spaces";

type CodeValueMessage =
  | "53 a code value with no ObjectId"
  | "53 a code value with no code value or ObjectId"
  | "54 a code value that names no activity code"
  | "54 a code value whose activity code isn't in the file"
  | "54 a code value with no code value, whose activity code isn't in the file"
  | "54 a code value with nothing"
  | "55 a code value with no code value"
  | "56 a code value under another value"
  | "57 a code value that's too long"
  | "57 a code value that's too long, used by three activities"
  | "58 a description that's too long"
  | "59 a code value's sequence number that isn't a number"
  | "59 a code value's sequence number, under an activity code whose name is only spaces"
  | "60 a bad color"
  | "60 a color with a # in the middle"
  | "61 a code value longer than its activity code allows"
  | `62 two code values alike${"" | ", with one description" | ", one with no description"}`
  | "63 code values with and without a sequence number";

type StoredDate = "Early Start" | "Early Finish" | "Late Start" | "Late Finish" | "Remaining Early Start" | "Remaining Early Finish" | "Remaining Late Start" | "Remaining Late Finish";
type Duration = "Planned Duration" | "Remaining Duration";

type ActivityMessage =
  | "64 an activity with no ObjectId"
  | "64 an activity with no Activity ID, name or ObjectId"
  | "65 an activity with no Activity ID"
  | "65 an activity with no Activity ID or name"
  | "66 an Activity ID with a space"
  | "66 an Activity ID with a space that's also too long"
  | "67 an Activity ID with a character OpenCPM doesn't take"
  | "67 an Activity ID with an emoji"
  | "67 an Activity ID with a tab"
  | `68 an Activity ID that starts with ${"." | "_" | "-"}`
  | "69 an Activity ID OpenCPM reserves"
  | "70 an Activity ID that's too long"
  | "70 an Activity ID that's too long, with three successors"
  | `71 no Activity ${"Type" | "Status"}`
  | `72 an unknown Activity ${"Type" | "Status"}`
  | "73 a WBS Summary activity"
  | "74 a milestone in progress"
  | "75 Completed with no Actual Finish"
  | "75 Completed with no Actual Start"
  | "75 In Progress with no Actual Start"
  | "75 a level of effort in progress with no Actual Start"
  | "75 a Start Milestone, Completed with no dates"
  | "75 a Finish Milestone, Completed with no dates"
  | `76 ${"Actual Start" | "Actual Finish" | StoredDate} not as P6 writes it`
  | `76 ${"Actual Start" | "Actual Finish"} on February 30`
  | "76 a finished Start Milestone with only an Actual Finish, on February 30"
  | "76 a finished Finish Milestone with only an Actual Start, on February 30"
  | "77 a WBS that isn't in the file"
  | "78 no calendar"
  | "79 a calendar that isn't in the file"
  | "79 a Resource calendar"
  | "79 a Resource calendar with no name"
  | "82 an unknown Primary Constraint"
  | "83 a constraint with no date"
  | "84 a constraint date not as P6 writes it"
  | "84 a constraint date on February 30"
  | "85 Mandatory Start"
  | "85 Mandatory Finish"
  | "86 a Secondary Constraint"
  | "87 an assigned code that names no activity code"
  | "87 an assigned code that names no value"
  | "88 an assigned code that isn't in the file"
  | "88 an assigned value that isn't in the file"
  | "88 an assigned value that isn't in the file, under an activity code whose name is only spaces"
  | "89 an assigned value of another activity code"
  | "89 an assigned value of another activity code, both with names that are only spaces"
  | `80 no ${Duration}`
  | `81 ${Duration} that isn't a number`
  | `81 ${Duration} that's infinite once it's in minutes`
  | `81 ${Duration} below zero`
  | `81 ${Duration} that's too large`;

type End = "predecessor" | "successor";

type RelationshipMessage =
  | `90 no ${End}`
  | "90 no predecessor or successor"
  | `91 a ${End} that isn't in the file`
  | "91 neither end is in the file"
  | `91 a ${End} that isn't in the file, on a relationship that names one project`
  | `92 a ${End} in another project`
  | "93 no Relationship Type"
  | "93 an unknown Relationship Type"
  | "94 no Lag"
  | "95 a Lag that isn't a number"
  | "95 a Lag that's infinite once it's in minutes"
  | "95 a Lag that's too large";

export type Message = FileMessage | ProjectMessage | CalendarMessage | WbsMessage | CodeMessage | CodeValueMessage | ActivityMessage | RelationshipMessage;

export type Expected = { readonly xml: string; readonly code: ErrorCode; readonly place: string; readonly message: string };

const AGAIN = "Export the project from P6 again.";
const SITE = wbs("100", "SITE", "Sitework");

const inFile = (xml: string, message: string): Expected => ({ xml, code: "C0802", place: "", message });

const project = (fields: Fields, place: string, wrong: string, code: ErrorCode = "C0802"): Expected => ({
  xml: p6({ project: fields }),
  code,
  place: `Project.${place}`,
  message: `Project 7001: ${wrong}`,
});

const fromTheFile: Record<FileMessage, Expected> = {
  "1 cut off": inFile(p6({}).slice(0, 900), "This P6 XML file is incomplete or damaged. Export it from P6 again."),
  "1 a character XML doesn't allow": inFile(
    p6({ project: { Name: "Tower&#1;" } }),
    "This P6 XML file holds &#1;, a number code for a character XML doesn't allow. Remove it from the file, or export the file from P6 again.",
  ),
  "1 a DOCTYPE definition OpenCPM can't read": inFile(
    p6({ project: { Name: "Tower &site;" } }).replace("<APIBusinessObjects", '<!DOCTYPE APIBusinessObjects [<!ENTITY site "A&amp;B">]><APIBusinessObjects'),
    "This P6 XML file uses &site;, and OpenCPM can't read how the file's DOCTYPE defines it. Replace &site; in the file with the text it stands for, or export the file from P6 again.",
  ),
  "1 the XML parser's own error": inFile(
    p6({}).replace("<APIBusinessObjects", '<!DOCTYPE APIBusinessObjects [<!ENTITY other SYSTEM "other.xml">]><APIBusinessObjects'),
    "External entities are not supported",
  ),
  "1 relationships but no activities": inFile(p6({ inside: SITE + relationship(1, 2, "Finish to Start") }), "This P6 XML file has relationships but no activities. Export it from P6 again."),
  "2 two root elements": inFile(`${p6({})}<Extra/>`, "This isn't a P6 XML file. Export the project from P6 as XML."),
  "3 no project": inFile("<APIBusinessObjects><Currency/></APIBusinessObjects>", "This file holds no P6 project. Export the project from P6 as XML."),
  "4 two projects": inFile(
    p6({}).replace("</APIBusinessObjects>", `${element("Project", { ...PROJECT_DEFAULTS, Id: "7002" })}</APIBusinessObjects>`),
    "This file holds 2 projects, and OpenCPM imports one at a time. Export one project from P6.",
  ),
};

const ZONED = "2027-03-01T00:00:00Z";
const FEBRUARY_30 = "2027-02-30T08:00:00";

const notAsWritten = (field: string, name: ProjectDate) => project({ [field]: ZONED }, field, `${name} "${ZONED}" isn't a date as P6 writes it`);
const notReal = (field: string, name: ProjectDate) => project({ [field]: FEBRUARY_30 }, field, `${name} "${FEBRUARY_30}" isn't a real date`, "C0801");
const unknownSetting = (field: string, name: Option) => project({ [field]: "banana" }, field, `OpenCPM doesn't know the setting "banana" for "${name}"`);
const noSetting = (field: string, name: NeededOption) => project({ [field]: undefined }, field, `it has no setting for "${name}"`);
const floatLimit = (limit: string, wrong: string) => project({ CriticalActivityFloatLimit: limit }, "CriticalActivityFloatLimit", `Total float less than or equal to "${limit}" ${wrong}`, "C0801");

const withOptionsBlock = (project: Fields, block: Fields) => p6({ project, inside: element("ScheduleOptions", block) + SITE + activity("A1000") });

const LONG_ID = "x".repeat(41);

const fromTheProject: Record<ProjectMessage, Expected> = {
  "12 no Project ID": { xml: p6({ project: { Id: undefined } }), code: "C0802", place: "Project.Id", message: 'Project "Clinic Addition": it has no Project ID' },
  "12 no Project ID or name": { xml: p6({ project: { Id: undefined, Name: undefined } }), code: "C0802", place: "Project.Id", message: "The project: it has no Project ID" },
  "13 a Project ID that's too long": { xml: p6({ project: { Id: LONG_ID } }), code: "C0802", place: "Project.Id", message: `Project ${LONG_ID}: a Project ID has to be 1 to 40 characters on one line` },
  "13 a Project ID on two lines": { xml: p6({ project: { Id: "July\n17" } }), code: "C0802", place: "Project.Id", message: String.raw`Project "July\n17": a Project ID has to be 1 to 40 characters on one line` },
  "14 no Planned Start": project({ PlannedStartDate: undefined }, "PlannedStartDate", "it has no Planned Start"),
  "14 no Data Date": project({ DataDate: undefined }, "DataDate", "it has no Data Date"),
  "15 Planned Start not as P6 writes it": notAsWritten("PlannedStartDate", "Planned Start"),
  "15 Data Date not as P6 writes it": notAsWritten("DataDate", "Data Date"),
  "15 Must Finish By not as P6 writes it": notAsWritten("MustFinishByDate", "Must Finish By"),
  "15 Planned Start on February 30": notReal("PlannedStartDate", "Planned Start"),
  "15 Data Date on February 30": notReal("DataDate", "Data Date"),
  "15 Must Finish By on February 30": notReal("MustFinishByDate", "Must Finish By"),
  "19 a bad WBS code separator": project({ WBSCodeSeparator: "ab" }, "WBSCodeSeparator", 'the WBS code separator "ab" has to be one character, and not a letter, a digit, a space or a double quote', "C0801"),
  "20 an unknown setting for Define critical activities as": unknownSetting("CriticalActivityPathType", "Define critical activities as"),
  "20 an unknown setting for When scheduling progressed activities use": unknownSetting("OutOfSequenceScheduleType", "When scheduling progressed activities use"),
  "20 an unknown setting for Calendar for scheduling Relationship Lag": unknownSetting("RelationshipLagCalendar", "Calendar for scheduling Relationship Lag"),
  "20 an unknown setting for Calculate Start-to-Start lag from": unknownSetting("StartToStartLagCalculationType", "Calculate Start-to-Start lag from"),
  "20 an unknown setting for Compute Total Float As": unknownSetting("ComputeTotalFloatType", "Compute Total Float As"),
  "20 an unknown setting inside ScheduleOptions": {
    xml: withOptionsBlock({}, { ComputeTotalFloatType: "banana" }),
    code: "C0802",
    place: "Project.ScheduleOptions.ComputeTotalFloatType",
    message: 'Project 7001: OpenCPM doesn\'t know the setting "banana" for "Compute Total Float As"',
  },
  "21 no setting for Define critical activities as": noSetting("CriticalActivityPathType", "Define critical activities as"),
  "21 no setting for When scheduling progressed activities use": noSetting("OutOfSequenceScheduleType", "When scheduling progressed activities use"),
  "21 no setting, with a ScheduleOptions block": {
    xml: withOptionsBlock({ OutOfSequenceScheduleType: undefined }, { ComputeTotalFloatType: "Finish Float = Late Finish - Early Finish" }),
    code: "C0802",
    place: "Project.OutOfSequenceScheduleType",
    message: 'Project 7001: it has no setting for "When scheduling progressed activities use"',
  },
  "22 a float limit that isn't a number": floatLimit("five", "isn't a number"),
  "22 a float limit that's infinite once it's in minutes": floatLimit("1e308", "isn't a number"),
  "22 a float limit below zero": floatLimit("-8", "can't be negative"),
  "22 a float limit that's too large": floatLimit("1e300", "isn't a value OpenCPM can hold"),
};

const NAME = "5-Day Week";
const THIS_CALENDAR = `Calendar "${NAME}"`;

const onCalendar = (calendars: string, place: string, message: string, code: ErrorCode = "C0802"): Expected => ({ xml: p6({ calendars }), code, place, message });

const hoursPerDay = (hours: string, wrong: string) => onCalendar(calendar("5", NAME, { hoursPerDay: hours }), "Calendar[0].HoursPerDay", `${THIS_CALENDAR}: Hours per Day "${hours}" ${wrong}`, "C0801");
const OUT_OF_RANGE = "has to be from 1 to 24, in steps of 0.5";

const exceptionOn = (date: string | undefined, periods = "") => element("HolidayOrException", { Date: date }, periods);
const withException = (exceptions: string) => calendar("5", NAME, { exceptions });

const badPeriod: Record<WorkPeriodHolder, (step: "Start" | "Finish", value: string, wrong: string, code: ErrorCode) => Expected> = {
  "in the work week": (step, value, wrong, code) =>
    onCalendar(
      calendar("5", NAME).replace(workTime("08:00:00", "15:59:00"), step === "Start" ? workTime(value, "15:59:00") : workTime("08:00:00", value)),
      `Calendar[0].StandardWorkWeek.StandardWorkHours[0].WorkTime[0].${step}`,
      `${THIS_CALENDAR}, Monday: the work period ${step.toLowerCase()} "${value}" ${wrong}`,
      code,
    ),
  "in an exception": (step, value, wrong, code) =>
    onCalendar(
      withException(exceptionOn("2026-12-24T00:00:00") + exceptionOn("2026-12-25T00:00:00", step === "Start" ? workTime(value, "15:59:00") : workTime("08:00:00", value))),
      `Calendar[0].HolidayOrExceptions.HolidayOrException[1].WorkTime[0].${step}`,
      `${THIS_CALENDAR}, exception 2026-12-25: the work period ${step.toLowerCase()} "${value}" ${wrong}`,
      code,
    ),
};

const NOT_A_TIME = "isn't a time as P6 writes it";
const badTime = (holder: WorkPeriodHolder, step: "Start" | "Finish") => badPeriod[holder](step, "8am", NOT_A_TIME, "C0802");
const badStart = (holder: WorkPeriodHolder, start: string) => badPeriod[holder]("Start", start, "has to be on the hour or half hour, such as 08:00:00 or 08:30:00", "C0801");
const badFinish = (holder: WorkPeriodHolder, finish: string) => badPeriod[holder]("Finish", finish, "has to be one minute before the hour or half hour, such as 15:59:00 or 16:29:00", "C0801");

const defaultCalendar = (objectId: string | undefined, wrong: string, others = "") => ({
  xml: p6({ project: { ActivityDefaultCalendarObjectId: objectId }, calendars: calendar("5", NAME) + others }),
  code: "C0802" as const,
  place: "Project.ActivityDefaultCalendarObjectId",
  message: `Project 7001: ${wrong}`,
});

const withoutField = (xml: string, name: string) => xml.replace(new RegExp(`<${name}>[^<]*</${name}>`), "");

const fromTheCalendars: Record<CalendarMessage, Expected> = {
  "16 no default calendar": defaultCalendar(undefined, "it has no default calendar"),
  "17 a default calendar that isn't in the file": defaultCalendar("55", `its default calendar isn't in this file (ObjectId 55). ${AGAIN}`),
  "18 a default calendar that's a Resource calendar": defaultCalendar("62", 'its default calendar "Crane" is a Resource calendar, which isn\'t in OpenCPM yet (CPM-80)', calendar("62", "Crane", { type: "Resource" })),
  "18 a default calendar that's a Resource calendar with no name": defaultCalendar("62", "its default calendar (ObjectId 62) is a Resource calendar, which isn't in OpenCPM yet (CPM-80)", calendar("62", " ", { type: "Resource" })),
  "31 a calendar with no ObjectId": onCalendar(withoutField(calendar("5", NAME), "ObjectId"), "Calendar[0].ObjectId", `${THIS_CALENDAR}: it has no ObjectId. ${AGAIN}`),
  "31 a Resource calendar with no ObjectId": onCalendar(
    calendar("5", NAME) + withoutField(calendar("62", "Crane", { type: "Resource" }), "ObjectId"),
    "Calendar[1].ObjectId",
    `Calendar "Crane": it has no ObjectId. ${AGAIN}`,
  ),
  "31 a calendar with no name or ObjectId": onCalendar(withoutField(calendar("5", ""), "ObjectId"), "Calendar[0].ObjectId", `A calendar with no name or ObjectId: it has no ObjectId. ${AGAIN}`),
  "32 a calendar name that's too long": onCalendar(calendar("5", "x".repeat(300)), "Calendar[0].Name", `Calendar "${"x".repeat(60)}…": a calendar name can have up to 255 characters, and this one has 300`, "C0801"),
  "33 an unknown calendar type": onCalendar(calendar("5", NAME, { type: "banana" }), "Calendar[0].Type", `${THIS_CALENDAR}: OpenCPM doesn't know the calendar type "banana"`),
  "34 no Hours per Day": onCalendar(withoutField(calendar("5", NAME), "HoursPerDay"), "Calendar[0].HoursPerDay", `${THIS_CALENDAR}: it has no Hours per Day`),
  "34 no Hours per Day, on a calendar inside the project with no name": {
    xml: p6({ inside: withoutField(calendar("6", ""), "HoursPerDay") + SITE + activity("A1000") }),
    code: "C0802",
    place: "Project.Calendar[0].HoursPerDay",
    message: "Calendar with ObjectId 6: it has no Hours per Day",
  },
  "35 Hours per Day that isn't a number": hoursPerDay("eight", "isn't a number"),
  "36 Hours per Day under 1": hoursPerDay("0.5", OUT_OF_RANGE),
  "36 Hours per Day over 24": hoursPerDay("24.5", OUT_OF_RANGE),
  "36 Hours per Day off the half hour": hoursPerDay("8.25", OUT_OF_RANGE),
  "36 Hours per Day out of range, after a Resource calendar": onCalendar(
    calendar("62", "Crane", { type: "Resource" }) + calendar("5", NAME, { hoursPerDay: "0.5" }),
    "Calendar[1].HoursPerDay",
    `${THIS_CALENDAR}: Hours per Day "0.5" ${OUT_OF_RANGE}`,
    "C0801",
  ),
  "37 a work week day with no name": onCalendar(
    calendar("5", NAME).replace("<DayOfWeek>Tuesday</DayOfWeek>", ""),
    "Calendar[0].StandardWorkWeek.StandardWorkHours[1].DayOfWeek",
    `${THIS_CALENDAR}: a day in its work week has no name`,
  ),
  "38 an unknown day": onCalendar(calendar("5", NAME).replace("Monday", "Mon"), "Calendar[0].StandardWorkWeek.StandardWorkHours[0].DayOfWeek", `${THIS_CALENDAR}: OpenCPM doesn't know the day "Mon"`),
  "39 an exception with no date": onCalendar(withException(exceptionOn(undefined)), "Calendar[0].HolidayOrExceptions.HolidayOrException[0].Date", `${THIS_CALENDAR}: an exception has no date`),
  "39 an exception with no date, in a second list of exceptions": onCalendar(
    withException(exceptionOn("2026-12-25T00:00:00")).replace("</Calendar>", `<HolidayOrExceptions>${exceptionOn(undefined)}</HolidayOrExceptions></Calendar>`),
    "Calendar[0].HolidayOrExceptions.HolidayOrException[1].Date",
    `${THIS_CALENDAR}: an exception has no date`,
  ),
  "40 an exception date not as P6 writes it": onCalendar(
    withException(exceptionOn("12/25/2026")),
    "Calendar[0].HolidayOrExceptions.HolidayOrException[0].Date",
    `${THIS_CALENDAR}: the exception date "12/25/2026" isn't a date as P6 writes it`,
  ),
  "40 an exception date on February 30": onCalendar(
    withException(exceptionOn("2027-02-30T00:00:00")),
    "Calendar[0].HolidayOrExceptions.HolidayOrException[0].Date",
    `${THIS_CALENDAR}: the exception date "2027-02-30T00:00:00" isn't a real date`,
    "C0801",
  ),
  "41 a start not as P6 writes it, in the work week": badTime("in the work week", "Start"),
  "41 a start not as P6 writes it, in an exception": badTime("in an exception", "Start"),
  "41 a finish not as P6 writes it, in the work week": badTime("in the work week", "Finish"),
  "41 a finish not as P6 writes it, in an exception": badTime("in an exception", "Finish"),
  "42 a start off the half hour, in the work week": badStart("in the work week", "08:15:00"),
  "42 a start off the half hour, in an exception": badStart("in an exception", "08:15:00"),
  "42 a start past the end of the day, in the work week": badStart("in the work week", "24:00:00"),
  "42 a start past the end of the day, in an exception": badStart("in an exception", "24:00:00"),
  "42 a start off the half hour, after an empty work period": onCalendar(
    withException(exceptionOn("2026-12-25T00:00:00", `<WorkTime/>${workTime("08:15:00", "15:59:00")}`)),
    "Calendar[0].HolidayOrExceptions.HolidayOrException[0].WorkTime[1].Start",
    `${THIS_CALENDAR}, exception 2026-12-25: the work period start "08:15:00" has to be on the hour or half hour, such as 08:00:00 or 08:30:00`,
    "C0801",
  ),
  "43 a finish off the half hour, in the work week": badFinish("in the work week", "16:30:00"),
  "43 a finish off the half hour, in an exception": badFinish("in an exception", "16:30:00"),
  "43 a finish past the end of the day, in the work week": badFinish("in the work week", "24:29:00"),
  "43 a finish past the end of the day, in an exception": badFinish("in an exception", "24:29:00"),
};

const onWbs = (inside: string, place: string, message: string, code: ErrorCode = "C0802", project: Fields = {}): Expected => ({
  xml: p6({ project, inside: `${inside}${activity("A1000", { WBSObjectId: "99" })}` }),
  code,
  place: `Project.WBS${place}`,
  message,
});

const LONG_CODE = "x".repeat(41);
const TOO_LONG = `a WBS code can have up to 40 characters, and "${LONG_CODE}" has 41`;
const TWINS = "two WBS side by side have this code";

const fromTheWbs: Record<WbsMessage, Expected> = {
  "23 a WBS with no ObjectId": onWbs(SITE + withoutField(wbs("101", "UTIL", "Utilities", "100"), "ObjectId"), "[1].ObjectId", `WBS "Utilities": it has no ObjectId. ${AGAIN}`),
  "23 a WBS with a code and no name or ObjectId": onWbs(withoutField(wbs("100", "SITE", " "), "ObjectId"), "[0].ObjectId", `WBS with code "SITE": it has no ObjectId. ${AGAIN}`),
  "23 a WBS with no code, name or ObjectId": onWbs(withoutField(wbs("100", undefined, ""), "ObjectId"), "[0].ObjectId", `A WBS with no code, name or ObjectId: it has no ObjectId. ${AGAIN}`),
  "24 a WBS under itself": onWbs(wbs("100", "A", "One", "200") + wbs("200", "B", "Two", "100"), "[0].ParentObjectId", `WBS "One": it sits under itself. ${AGAIN}`),
  "24 a WBS with no name, under itself": onWbs(wbs("100", "A", "", "100"), "[0].ParentObjectId", `WBS with code "A": it sits under itself. ${AGAIN}`),
  "25 a WBS code with a . in it": onWbs(wbs("100", "A.B", "Sitework"), "[0].Code", 'WBS "Sitework": the WBS code "A.B" can\'t have a "." in it', "C0509"),
  "26 a WBS code with the project's separator in it": onWbs(
    wbs("100", "A/B", "Sitework"),
    "[0].Code",
    'WBS "Sitework": the WBS code "A/B" can\'t have the project\'s WBS code separator "/" in it',
    "C0509",
    { WBSCodeSeparator: "/" },
  ),
  "27 a WBS code that's too long": onWbs(SITE + wbs("101", LONG_CODE, "Utilities", "100"), "[1].Code", `WBS "Utilities": ${TOO_LONG}`, "C0801"),
  "27 a WBS code that's too long, on a WBS with no name": onWbs(wbs("100", LONG_CODE, ""), "[0].Code", `WBS with ObjectId 100: ${TOO_LONG}`, "C0801"),
  "27 a WBS code that's too long, with two WBS and three activities under it": onWbs(
    wbs("100", LONG_CODE, "Sitework") + wbs("101", "UTIL", "Utilities", "100") + wbs("102", "PAVE", "Paving", "100") + ["A1", "A2", "A3"].map((id) => activity(id, { WBSObjectId: "101" })).join(""),
    "[0].Code",
    `WBS "Sitework": ${TOO_LONG}`,
    "C0801",
  ),
  "28 a reserved WBS code": onWbs(wbs("100", "node_modules", "Sitework"), "[0].Code", 'WBS "Sitework": OpenCPM reserves the WBS code "node_modules"', "C0801"),
  "9 a WBS sequence number that isn't whole": onWbs(SITE + wbs("101", "UTIL", "Utilities", "100", "1.5"), "[1].SequenceNumber", 'WBS SITE.UTIL: sequence number "1.5" isn\'t a whole number', "C0801"),
  "29 a WBS sequence number that isn't a number": onWbs(wbs("100", "SITE", "Sitework", undefined, "first"), "[0].SequenceNumber", 'WBS SITE: sequence number "first" isn\'t a number', "C0801"),
  "29 a WBS sequence number that's too large": onWbs(wbs("100", "SITE A", "Sitework", undefined, "1e300"), "[0].SequenceNumber", 'WBS "SITE A": sequence number "1e300" isn\'t a value OpenCPM can hold', "C0801"),
  "29 a bad sequence number under a WBS with no code": onWbs(
    wbs("100", undefined, "Sitework") + wbs("101", "UTIL", "Utilities", "100", "first"),
    "[1].SequenceNumber",
    'WBS "Utilities": sequence number "first" isn\'t a number',
    "C0801",
  ),
  "29 a bad sequence number on a WBS with no code or name": onWbs(wbs("100", undefined, "", undefined, "first"), "[0].SequenceNumber", 'WBS with ObjectId 100: sequence number "first" isn\'t a number', "C0801"),
  "29 a bad sequence number, with the project's own separator": onWbs(
    SITE + wbs("101", "UTIL", "Utilities", "100", "first"),
    "[1].SequenceNumber",
    'WBS "SITE/UTIL": sequence number "first" isn\'t a number',
    "C0801",
    { WBSCodeSeparator: "/" },
  ),
  "30 two WBS with one code": onWbs(SITE + wbs("101", "R", "Area 1", "100") + wbs("102", "R", "Area 2", "100"), "[2].Code", `WBS SITE.R: ${TWINS}, "Area 1" and "Area 2"`, "C0502"),
  "30 two WBS with one code and one name": onWbs(wbs("101", "R", "Area 1") + wbs("102", "R", "Area 1"), "[1].Code", `WBS R: ${TWINS}, both named "Area 1"`, "C0502"),
  "30 two WBS with one code, one with no name": onWbs(wbs("101", "R", " ") + wbs("102", "R", "Area 2"), "[1].Code", `WBS R: ${TWINS}`, "C0502"),
  "30 two WBS with one code, under one with no code": onWbs(
    wbs("100", undefined, "Sitework") + wbs("101", "R", "Area 1", "100") + wbs("102", "R", "Area 2", "100"),
    "[2].Code",
    `WBS with code "R": ${TWINS}, "Area 1" and "Area 2"`,
    "C0502",
  ),
  "30 two WBS with one code, each with a child of one code": onWbs(
    wbs("101", "R", "Area 1") + wbs("102", "R", "Area 2") + wbs("103", "S", "East", "101") + wbs("104", "S", "West", "102"),
    "[1].Code",
    `WBS R: ${TWINS}, "Area 1" and "Area 2"`,
    "C0502",
  ),
};

const codeType = (fields: Fields = {}) => element("ActivityCodeType", { ObjectId: "71", Name: "TRADES", Scope: "Global", ...fields });
const codeValue = (fields: Fields = {}) => element("ActivityCode", { ObjectId: "710", CodeTypeObjectId: "71", CodeValue: "N", ...fields });
const assigned = (typeObjectId: string | undefined, valueObjectId: string | undefined) => element("Code", { TypeObjectId: typeObjectId, ValueObjectId: valueObjectId });

const onCodes = (codes: string, place: string, message: string, code: ErrorCode = "C0802"): Expected => ({ xml: p6({ codes }), code, place, message });
const onTrades = (fields: Fields, field: string, wrong: string, code: ErrorCode = "C0802") => onCodes(codeType(fields), `ActivityCodeType[0].${field}`, `Activity code "TRADES": ${wrong}`, code);
const onValueN = (fields: Fields, field: string, wrong: string, code: ErrorCode = "C0802") => onCodes(codeType() + codeValue(fields), `ActivityCode[0].${field}`, `Activity code "TRADES", value "N": ${wrong}`, code);

const usedByThree = (codes: string, place: string, message: string): Expected => ({
  xml: p6({ codes, inside: SITE + ["A1", "A2", "A3"].map((id) => activity(id, {}, assigned("71", "710"))).join("") }),
  code: "C0801",
  place,
  message,
});

const LONG_NAME = "x".repeat(41);
const LONG_VALUE = "x".repeat(61);
const NOT_FROM_1_TO_60 = "has to be a whole number from 1 to 60";
const ALL_CODES_OR_NONE = "Either all activity codes have one or none do.";

const badMaximumLength = (length: string) => onTrades({ Length: length }, "Length", `the maximum length "${length}" ${NOT_FROM_1_TO_60}`, "C0801");
const badCodeSequence = (sequence: string, wrong: string) => onTrades({ SequenceNumber: sequence }, "SequenceNumber", `sequence number "${sequence}" ${wrong}`, "C0801");
const twoWithOneName = (first: Fields, later: Fields, wrong: string) => onCodes(codeType(first) + codeType({ ObjectId: "72", ...later }), "ActivityCodeType[1].Name", `Activity code "TRADES": ${wrong}`, "C0514");

const fromTheCodes: Record<CodeMessage, Expected> = {
  "44 an activity code with no ObjectId": onTrades({ ObjectId: undefined }, "ObjectId", `it has no ObjectId. ${AGAIN}`),
  "44 an activity code with no name or ObjectId": onCodes(codeType({ ObjectId: undefined, Name: undefined }), "ActivityCodeType[0].ObjectId", `An activity code with no name or ObjectId: it has no ObjectId. ${AGAIN}`),
  "45 an activity code with no name": onCodes(codeType({ Name: undefined }), "ActivityCodeType[0].Name", "Activity code with ObjectId 71: it has no activity code name"),
  "46 an activity code name that's too long": onCodes(codeType({ Name: LONG_NAME }), "ActivityCodeType[0].Name", `Activity code "${LONG_NAME}": an activity code name can have up to 40 characters, and this one has 41`, "C0801"),
  "46 an activity code name that's too long, used by three activities": usedByThree(
    codeType({ Name: LONG_NAME }) + codeValue(),
    "ActivityCodeType[0].Name",
    `Activity code "${LONG_NAME}": an activity code name can have up to 40 characters, and this one has 41`,
  ),
  "47 an unknown scope": onTrades({ Scope: "banana" }, "Scope", 'OpenCPM doesn\'t know the scope "banana"'),
  "47 an unknown scope, on a code whose name is only spaces": onCodes(codeType({ Name: "  ", Scope: "banana" }), "ActivityCodeType[0].Scope", 'Activity code with ObjectId 71: OpenCPM doesn\'t know the scope "banana"'),
  "48 a maximum length that's 0": badMaximumLength("0"),
  "48 a maximum length that's over 60": badMaximumLength("61"),
  "48 a maximum length that's not whole": badMaximumLength("2.5"),
  "48 a maximum length that's not a number": badMaximumLength("five"),
  "49 an unknown Secure Code": onTrades({ IsSecureCode: "banana" }, "IsSecureCode", 'OpenCPM doesn\'t know the setting "banana" for "Secure Code"'),
  "50 an activity code's sequence number that isn't a number": badCodeSequence("first", "isn't a number"),
  "50 an activity code's sequence number that isn't whole": badCodeSequence("1.5", "isn't a whole number"),
  "50 an activity code's sequence number that is too large": badCodeSequence("1e300", "isn't a value OpenCPM can hold"),
  "51 two activity codes with one name, one Global and one Project": twoWithOneName({}, { Scope: "Project" }, "two activity codes have this name, one Global and one Project"),
  "51 two activity codes with one name, the project's own first in the file": {
    xml: p6({ inside: codeType({ ObjectId: "72", Scope: "Project" }) + SITE + activity("A1000") }).replace("</APIBusinessObjects>", `${codeType({ Scope: "EPS" })}</APIBusinessObjects>`),
    code: "C0514",
    place: "Project.ActivityCodeType[0].Name",
    message: 'Activity code "TRADES": two activity codes have this name, one EPS and one Project',
  },
  "51 two activity codes with one name, one Global and one with no scope": twoWithOneName({}, { Scope: undefined }, "two activity codes have this name, one Global and one Project"),
  "51 two activity codes with one name and one scope": twoWithOneName({}, {}, "two Global activity codes have this name"),
  "52 activity codes with and without a sequence number": onCodes(
    codeType() + codeType({ ObjectId: "72", Name: "AREA", SequenceNumber: "1" }),
    "ActivityCodeType[0].SequenceNumber",
    `Activity code "TRADES": it has no sequence number, but activity code "AREA" has one. ${ALL_CODES_OR_NONE}`,
    "C0516",
  ),
  "52 activity codes with and without a sequence number, the numbered one with a name that's only spaces": onCodes(
    codeType() + codeType({ ObjectId: "72", Name: "  ", SequenceNumber: "1" }),
    "ActivityCodeType[0].SequenceNumber",
    `Activity code "TRADES": it has no sequence number, but activity code with ObjectId 72 has one. ${ALL_CODES_OR_NONE}`,
    "C0516",
  ),
};

const twoAlike = (first: string | undefined, later: string | undefined, descriptions: string) =>
  onCodes(
    codeType() + codeValue({ Description: first }) + codeValue({ ObjectId: "711", Description: later }),
    "ActivityCode[1].CodeValue",
    `Activity code "TRADES", value "N": two values of this activity code are the same${descriptions}`,
    "C0515",
  );

const fromTheCodeValues: Record<CodeValueMessage, Expected> = {
  "53 a code value with no ObjectId": onValueN({ ObjectId: undefined }, "ObjectId", `it has no ObjectId. ${AGAIN}`),
  "53 a code value with no code value or ObjectId": onCodes(
    codeType() + codeValue({ ObjectId: undefined, CodeValue: undefined }),
    "ActivityCode[0].ObjectId",
    `Activity code "TRADES", a value with no code value or ObjectId: it has no ObjectId. ${AGAIN}`,
  ),
  "54 a code value that names no activity code": onCodes(codeType() + codeValue({ CodeTypeObjectId: undefined }), "ActivityCode[0].CodeTypeObjectId", `Activity code value "N": it names no activity code. ${AGAIN}`),
  "54 a code value whose activity code isn't in the file": onCodes(
    codeType() + codeValue({ CodeTypeObjectId: "55" }),
    "ActivityCode[0].CodeTypeObjectId",
    `Activity code value "N": its activity code isn't in this file (ObjectId 55). ${AGAIN}`,
  ),
  "54 a code value with no code value, whose activity code isn't in the file": onCodes(
    codeType() + codeValue({ CodeTypeObjectId: "55", CodeValue: undefined }),
    "ActivityCode[0].CodeTypeObjectId",
    `Activity code value with ObjectId 710: its activity code isn't in this file (ObjectId 55). ${AGAIN}`,
  ),
  "54 a code value with nothing": onCodes(codeType() + element("ActivityCode", { Description: "North" }), "ActivityCode[0].ObjectId", `An activity code value with no code value or ObjectId: it has no ObjectId. ${AGAIN}`),
  "55 a code value with no code value": onCodes(codeType() + codeValue({ CodeValue: undefined }), "ActivityCode[0].CodeValue", 'Activity code "TRADES", value with ObjectId 710: it has no code value'),
  "56 a code value under another value": onValueN({ ParentObjectId: "700" }, "ParentObjectId", "it sits under another value, which isn't in OpenCPM yet (CPM-65)"),
  "57 a code value that's too long": onCodes(
    codeType() + codeValue({ CodeValue: LONG_VALUE }),
    "ActivityCode[0].CodeValue",
    `Activity code "TRADES", value "${"x".repeat(60)}…": a code value can have up to 60 characters, and this one has 61`,
    "C0801",
  ),
  "57 a code value that's too long, used by three activities": usedByThree(
    codeType() + codeValue({ CodeValue: LONG_VALUE }),
    "ActivityCode[0].CodeValue",
    `Activity code "TRADES", value "${"x".repeat(60)}…": a code value can have up to 60 characters, and this one has 61`,
  ),
  "58 a description that's too long": onValueN({ Description: "x".repeat(130) }, "Description", "a description can have up to 120 characters, and this one has 130", "C0801"),
  "59 a code value's sequence number that isn't a number": onValueN({ SequenceNumber: "first" }, "SequenceNumber", 'sequence number "first" isn\'t a number', "C0801"),
  "59 a code value's sequence number, under an activity code whose name is only spaces": onCodes(
    codeType({ Name: "  " }) + codeValue({ SequenceNumber: "1.5" }),
    "ActivityCode[0].SequenceNumber",
    'Activity code with ObjectId 71, value "N": sequence number "1.5" isn\'t a whole number',
    "C0801",
  ),
  "60 a bad color": onValueN({ Color: "#banana" }, "Color", 'the color "#banana" isn\'t six hex digits, such as #FF0000', "C0801"),
  "60 a color with a # in the middle": onValueN({ Color: "9999#ff" }, "Color", 'the color "9999#ff" isn\'t six hex digits, such as #FF0000', "C0801"),
  "61 a code value longer than its activity code allows": onCodes(
    codeType({ Length: "3" }) + codeValue({ CodeValue: "NORTH" }),
    "ActivityCode[0].CodeValue",
    'Activity code "TRADES", value "NORTH": it has 5 characters, and this activity code allows 3',
    "C0513",
  ),
  "62 two code values alike": twoAlike("North", "Nord", ', "North" and "Nord"'),
  "62 two code values alike, with one description": twoAlike("North", "North", ""),
  "62 two code values alike, one with no description": twoAlike("North", undefined, ""),
  "63 code values with and without a sequence number": onCodes(
    codeType() + codeValue() + codeValue({ ObjectId: "711", CodeValue: "S", SequenceNumber: "1" }),
    "ActivityCode[0].SequenceNumber",
    'Activity code "TRADES", value "N": it has no sequence number, but value "S" has one. Either all values of an activity code have one or none do.',
    "C0516",
  ),
};

const ACTUALS = { ActualStartDate: "2027-02-01T08:00:00", ActualFinishDate: "2027-02-05T16:00:00" };
const IN_PROGRESS = { Status: "In Progress", ActualStartDate: ACTUALS.ActualStartDate };
const COMPLETED = { Status: "Completed", ...ACTUALS };

const onActivity = (item: string, id: string, fields: Fields, field: string, wrong: string, code: ErrorCode = "C0802"): Expected => ({
  xml: p6({ inside: SITE + activity("A1000") + activity(id, fields) }),
  code,
  place: `Project.Activity[1].${field}`,
  message: `${item}: ${wrong}`,
});
const onA1010 = (fields: Fields, field: string, wrong: string, code?: ErrorCode) => onActivity("Activity A1010", "A1010", fields, field, wrong, code);

const badId = (id: string, shown: string, wrong: string) => onActivity(`Activity ${shown}`, id, {}, "Id", wrong, "C0801");
const A_SPACE = "an Activity ID can't have a space";
const BAD_START = "an Activity ID has to start with a letter or a digit";
const ID_TOO_LONG = "an Activity ID can have up to 40 characters, and this one has 41";

const activityDateNotAsWritten = (field: string, name: string) => onA1010({ [field]: ZONED }, field, `${name} "${ZONED}" isn't a date as P6 writes it`);
const activityDateNotReal = (fields: Fields, field: string, name: string) => onA1010({ ...fields, [field]: FEBRUARY_30 }, field, `${name} "${FEBRUARY_30}" isn't a real date`, "C0801");

const badDuration = (field: "PlannedDuration" | "RemainingDuration", hours: string | undefined, wrong: string) => onA1010({ ...IN_PROGRESS, [field]: hours }, field, wrong, "C0801");

const onItsCalendar = (objectId: string | undefined, wrong: string, others = ""): Expected => ({
  xml: p6({ calendars: calendar("5", NAME) + others, inside: SITE + activity("A1010", { CalendarObjectId: objectId }) }),
  code: "C0802",
  place: "Project.Activity[0].CalendarObjectId",
  message: `Activity A1010: ${wrong}`,
});

const onItsCode = (typeObjectId: string | undefined, valueObjectId: string | undefined, field: "TypeObjectId" | "ValueObjectId", wrong: string, [area, phase] = ["AREA", "PHASE"]): Expected => ({
  xml: p6({
    codes: codeType({ ObjectId: "71", Name: area }) + codeType({ ObjectId: "72", Name: phase }) + codeValue() + codeValue({ ObjectId: "720", CodeTypeObjectId: "72" }),
    inside: SITE + activity("A1010", {}, assigned("71", "710") + assigned(typeObjectId, valueObjectId)),
  }),
  code: "C0802",
  place: `Project.Activity[0].Code[1].${field}`,
  message: `Activity A1010: ${wrong}`,
});

const START_ON = { PrimaryConstraintType: "Start On" };

const fromTheActivities: Record<ActivityMessage, Expected> = {
  "64 an activity with no ObjectId": onA1010({ ObjectId: undefined }, "ObjectId", `it has no ObjectId. ${AGAIN}`),
  "64 an activity with no Activity ID, name or ObjectId": onActivity("An activity with no Activity ID, name or ObjectId", "", { ObjectId: undefined, Name: "" }, "ObjectId", `it has no ObjectId. ${AGAIN}`),
  "65 an activity with no Activity ID": onActivity('Activity "Pour slab"', "", { Name: "Pour slab" }, "Id", "it has no Activity ID"),
  "65 an activity with no Activity ID or name": onActivity("Activity with ObjectId 12", "", { Name: " ", ObjectId: "12" }, "Id", "it has no Activity ID"),
  "66 an Activity ID with a space": badId("A 10", '"A 10"', A_SPACE),
  "66 an Activity ID with a space that's also too long": badId(`A ${"x".repeat(40)}`, `"A ${"x".repeat(40)}"`, A_SPACE),
  "67 an Activity ID with a character OpenCPM doesn't take": badId("A#10/2", '"A#10/2"', 'an Activity ID can\'t have "#" in OpenCPM'),
  "67 an Activity ID with an emoji": badId("A🏗10", '"A🏗10"', 'an Activity ID can\'t have "🏗" in OpenCPM'),
  "67 an Activity ID with a tab": badId("A\t10", String.raw`"A\t10"`, String.raw`an Activity ID can't have "\t" in OpenCPM`),
  "68 an Activity ID that starts with .": badId(".A10", ".A10", BAD_START),
  "68 an Activity ID that starts with _": badId("_A10", "_A10", BAD_START),
  "68 an Activity ID that starts with -": badId("-A10", "-A10", BAD_START),
  "69 an Activity ID OpenCPM reserves": badId("code", "code", 'OpenCPM reserves the word "code", so it can\'t be an Activity ID'),
  "70 an Activity ID that's too long": badId("x".repeat(41), "x".repeat(41), ID_TOO_LONG),
  "70 an Activity ID that's too long, with three successors": {
    xml: p6({
      inside:
        SITE +
        activity("x".repeat(41), { ObjectId: "1" }) +
        ["2", "3", "4"].map((objectId) => activity(`A${objectId}`, { ObjectId: objectId })).join("") +
        [2, 3, 4].map((successor) => relationship(1, successor, "Finish to Start")).join(""),
    }),
    code: "C0801",
    place: "Project.Activity[0].Id",
    message: `Activity ${"x".repeat(41)}: ${ID_TOO_LONG}`,
  },
  "71 no Activity Type": onA1010({ Type: undefined }, "Type", "it has no Activity Type"),
  "71 no Activity Status": onA1010({ Status: undefined }, "Status", "it has no Activity Status"),
  "72 an unknown Activity Type": onA1010({ Type: "banana" }, "Type", 'OpenCPM doesn\'t know the Activity Type "banana"'),
  "72 an unknown Activity Status": onA1010({ Status: "banana" }, "Status", 'OpenCPM doesn\'t know the Activity Status "banana"'),
  "73 a WBS Summary activity": onA1010({ Type: "WBS Summary" }, "Type", "it's a WBS Summary activity, which OpenCPM doesn't have. OpenCPM rolls up every WBS by itself."),
  "74 a milestone in progress": onA1010({ ...IN_PROGRESS, Type: "Start Milestone" }, "Status", "a milestone can't be In Progress"),
  "75 Completed with no Actual Finish": onA1010({ ...COMPLETED, ActualFinishDate: undefined }, "ActualFinishDate", "it's Completed and has no Actual Finish"),
  "75 Completed with no Actual Start": onA1010({ ...COMPLETED, ActualStartDate: undefined }, "ActualStartDate", "it's Completed and has no Actual Start"),
  "75 In Progress with no Actual Start": onA1010({ Status: "In Progress" }, "ActualStartDate", "it's In Progress and has no Actual Start"),
  "75 a level of effort in progress with no Actual Start": onA1010({ Type: "Level of Effort", Status: "In Progress" }, "ActualStartDate", "it's In Progress and has no Actual Start"),
  "75 a Start Milestone, Completed with no dates": onA1010({ Type: "Start Milestone", Status: "Completed" }, "ActualStartDate", "it's Completed and has no Actual Start"),
  "75 a Finish Milestone, Completed with no dates": onA1010({ Type: "Finish Milestone", Status: "Completed" }, "ActualFinishDate", "it's Completed and has no Actual Finish"),
  "76 Actual Start not as P6 writes it": activityDateNotAsWritten("ActualStartDate", "Actual Start"),
  "76 Actual Finish not as P6 writes it": activityDateNotAsWritten("ActualFinishDate", "Actual Finish"),
  "76 Early Start not as P6 writes it": activityDateNotAsWritten("EarlyStartDate", "Early Start"),
  "76 Early Finish not as P6 writes it": activityDateNotAsWritten("EarlyFinishDate", "Early Finish"),
  "76 Late Start not as P6 writes it": activityDateNotAsWritten("LateStartDate", "Late Start"),
  "76 Late Finish not as P6 writes it": activityDateNotAsWritten("LateFinishDate", "Late Finish"),
  "76 Remaining Early Start not as P6 writes it": activityDateNotAsWritten("RemainingEarlyStartDate", "Remaining Early Start"),
  "76 Remaining Early Finish not as P6 writes it": activityDateNotAsWritten("RemainingEarlyFinishDate", "Remaining Early Finish"),
  "76 Remaining Late Start not as P6 writes it": activityDateNotAsWritten("RemainingLateStartDate", "Remaining Late Start"),
  "76 Remaining Late Finish not as P6 writes it": activityDateNotAsWritten("RemainingLateFinishDate", "Remaining Late Finish"),
  "76 Actual Start on February 30": activityDateNotReal(COMPLETED, "ActualStartDate", "Actual Start"),
  "76 Actual Finish on February 30": activityDateNotReal(COMPLETED, "ActualFinishDate", "Actual Finish"),
  "76 a finished Start Milestone with only an Actual Finish, on February 30": activityDateNotReal({ Type: "Start Milestone", Status: "Completed" }, "ActualFinishDate", "Actual Finish"),
  "76 a finished Finish Milestone with only an Actual Start, on February 30": activityDateNotReal({ Type: "Finish Milestone", Status: "Completed" }, "ActualStartDate", "Actual Start"),
  "77 a WBS that isn't in the file": onA1010({ WBSObjectId: "555" }, "WBSObjectId", `its WBS isn't in this file (ObjectId 555). ${AGAIN}`),
  "78 no calendar": onItsCalendar(undefined, "it has no calendar"),
  "79 a calendar that isn't in the file": onItsCalendar("55", `its calendar isn't in this file (ObjectId 55). ${AGAIN}`),
  "79 a Resource calendar": onItsCalendar("62", 'its calendar "Crane" is a Resource calendar, which isn\'t in OpenCPM yet (CPM-80)', calendar("62", "Crane", { type: "Resource" })),
  "79 a Resource calendar with no name": onItsCalendar("62", "its calendar (ObjectId 62) is a Resource calendar, which isn't in OpenCPM yet (CPM-80)", calendar("62", "", { type: "Resource" })),
  "82 an unknown Primary Constraint": onA1010({ PrimaryConstraintType: "banana" }, "PrimaryConstraintType", 'OpenCPM doesn\'t know the Primary Constraint "banana"'),
  "83 a constraint with no date": onA1010(START_ON, "PrimaryConstraintDate", "its constraint, Start On, has no date"),
  "84 a constraint date not as P6 writes it": onA1010({ ...START_ON, PrimaryConstraintDate: ZONED }, "PrimaryConstraintDate", `Primary Constraint Date "${ZONED}" isn't a date as P6 writes it`),
  "84 a constraint date on February 30": activityDateNotReal(START_ON, "PrimaryConstraintDate", "Primary Constraint Date"),
  "85 Mandatory Start": onA1010({ PrimaryConstraintType: "Mandatory Start" }, "PrimaryConstraintType", "Mandatory Start isn't in OpenCPM yet (CPM-22)", "C0902"),
  "85 Mandatory Finish": onA1010({ PrimaryConstraintType: "Mandatory Finish" }, "PrimaryConstraintType", "Mandatory Finish isn't in OpenCPM yet (CPM-22)", "C0902"),
  "86 a Secondary Constraint": onA1010({ SecondaryConstraintType: "Finish On" }, "SecondaryConstraintType", 'it has a Secondary Constraint, "Finish On", which isn\'t in OpenCPM yet (CPM-22)', "C0901"),
  "87 an assigned code that names no activity code": onItsCode(undefined, "720", "TypeObjectId", "one of its activity codes names no activity code"),
  "87 an assigned code that names no value": onItsCode("72", undefined, "ValueObjectId", "one of its activity codes names no value"),
  "88 an assigned code that isn't in the file": onItsCode("999", "720", "TypeObjectId", `one of its activity codes isn't in this file (ObjectId 999). ${AGAIN}`),
  "88 an assigned value that isn't in the file": onItsCode("72", "999", "ValueObjectId", `its value for activity code "PHASE" isn't in this file (ObjectId 999). ${AGAIN}`),
  "88 an assigned value that isn't in the file, under an activity code whose name is only spaces": onItsCode(
    "72",
    "999",
    "ValueObjectId",
    `its value for activity code with ObjectId 72 isn't in this file (ObjectId 999). ${AGAIN}`,
    ["AREA", "  "],
  ),
  "89 an assigned value of another activity code": onItsCode("71", "720", "ValueObjectId", 'it has value "N" under activity code "AREA", but that value belongs to activity code "PHASE"'),
  "89 an assigned value of another activity code, both with names that are only spaces": onItsCode(
    "71",
    "720",
    "ValueObjectId",
    'it has value "N" under activity code with ObjectId 71, but that value belongs to activity code with ObjectId 72',
    [" ", "  "],
  ),
  "80 no Planned Duration": badDuration("PlannedDuration", undefined, "it has no Planned Duration"),
  "80 no Remaining Duration": badDuration("RemainingDuration", undefined, "it has no Remaining Duration"),
  "81 Planned Duration that isn't a number": badDuration("PlannedDuration", "five", 'Planned Duration "five" isn\'t a number'),
  "81 Planned Duration that's infinite once it's in minutes": badDuration("PlannedDuration", "1e308", 'Planned Duration "1e308" isn\'t a number'),
  "81 Planned Duration below zero": badDuration("PlannedDuration", "-8", 'Planned Duration "-8" can\'t be negative'),
  "81 Planned Duration that's too large": badDuration("PlannedDuration", "1e300", 'Planned Duration "1e300" isn\'t a value OpenCPM can hold'),
  "81 Remaining Duration that isn't a number": badDuration("RemainingDuration", "five", 'Remaining Duration "five" isn\'t a number'),
  "81 Remaining Duration that's infinite once it's in minutes": badDuration("RemainingDuration", "1e308", 'Remaining Duration "1e308" isn\'t a number'),
  "81 Remaining Duration below zero": badDuration("RemainingDuration", "-8", 'Remaining Duration "-8" can\'t be negative'),
  "81 Remaining Duration that's too large": badDuration("RemainingDuration", "1e300", 'Remaining Duration "1e300" isn\'t a value OpenCPM can hold'),
};

const onRelationship = (item: string, fields: Fields, field: string, wrong: string, code: ErrorCode = "C0802"): Expected => ({
  xml: p6({
    inside:
      SITE +
      activity("A1010", { ObjectId: "1" }) +
      activity("A1020", { ObjectId: "2" }) +
      relationship(1, 2, "Start to Start") +
      element("Relationship", {
        PredecessorActivityObjectId: "1",
        PredecessorProjectObjectId: "888",
        SuccessorActivityObjectId: "2",
        SuccessorProjectObjectId: "888",
        Type: "Finish to Start",
        Lag: "0",
        ...fields,
      }),
  }),
  code,
  place: `Project.Relationship[1].${field}`,
  message: `${item}: ${wrong}`,
});
const onA1010ToA1020 = (fields: Fields, field: string, wrong: string, code?: ErrorCode) => onRelationship("Relationship A1010 to A1020", fields, field, wrong, code);

const fromTheRelationships: Record<RelationshipMessage, Expected> = {
  "90 no predecessor": onRelationship("Relationship to A1020", { PredecessorActivityObjectId: undefined }, "PredecessorActivityObjectId", "it has no predecessor"),
  "90 no successor": onRelationship("Relationship from A1010", { SuccessorActivityObjectId: undefined }, "SuccessorActivityObjectId", "it has no successor"),
  "90 no predecessor or successor": onRelationship("A relationship", { PredecessorActivityObjectId: undefined, SuccessorActivityObjectId: undefined }, "PredecessorActivityObjectId", "it has no predecessor"),
  "91 a predecessor that isn't in the file": onRelationship("Relationship to A1020", { PredecessorActivityObjectId: "999" }, "PredecessorActivityObjectId", `its predecessor isn't in this file (ObjectId 999). ${AGAIN}`),
  "91 a successor that isn't in the file": onRelationship("Relationship from A1010", { SuccessorActivityObjectId: "999" }, "SuccessorActivityObjectId", `its successor isn't in this file (ObjectId 999). ${AGAIN}`),
  "91 neither end is in the file": onRelationship(
    "A relationship",
    { PredecessorActivityObjectId: "998", SuccessorActivityObjectId: "999" },
    "PredecessorActivityObjectId",
    `its predecessor isn't in this file (ObjectId 998). ${AGAIN}`,
  ),
  "91 a predecessor that isn't in the file, on a relationship that names one project": onRelationship(
    "Relationship to A1020",
    { PredecessorActivityObjectId: "999", SuccessorProjectObjectId: undefined },
    "PredecessorActivityObjectId",
    `its predecessor isn't in this file (ObjectId 999). ${AGAIN}`,
  ),
  "91 a successor that isn't in the file, on a relationship that names one project": onRelationship(
    "Relationship from A1010",
    { SuccessorActivityObjectId: "999", PredecessorProjectObjectId: undefined },
    "SuccessorActivityObjectId",
    `its successor isn't in this file (ObjectId 999). ${AGAIN}`,
  ),
  "92 a predecessor in another project": onRelationship(
    "Relationship to A1020",
    { PredecessorActivityObjectId: "999", PredecessorProjectObjectId: "777" },
    "PredecessorActivityObjectId",
    "its predecessor is in another project",
  ),
  "92 a successor in another project": onRelationship(
    "Relationship from A1010",
    { SuccessorActivityObjectId: "999", SuccessorProjectObjectId: "777" },
    "SuccessorActivityObjectId",
    "its successor is in another project",
  ),
  "93 no Relationship Type": onA1010ToA1020({ Type: undefined }, "Type", "it has no Relationship Type"),
  "93 an unknown Relationship Type": onA1010ToA1020({ Type: "Finish-Start" }, "Type", 'OpenCPM doesn\'t know the type "Finish-Start"'),
  "94 no Lag": onA1010ToA1020({ Lag: undefined }, "Lag", "it has no Lag", "C0801"),
  "95 a Lag that isn't a number": onA1010ToA1020({ Lag: "five" }, "Lag", 'Lag "five" isn\'t a number', "C0801"),
  "95 a Lag that's infinite once it's in minutes": onA1010ToA1020({ Lag: "-1e308" }, "Lag", 'Lag "-1e308" isn\'t a number', "C0801"),
  "95 a Lag that's too large": onA1010ToA1020({ Lag: "-1e300" }, "Lag", 'Lag "-1e300" isn\'t a value OpenCPM can hold', "C0801"),
};

export const MESSAGES: Readonly<Record<Message, Expected>> = { ...fromTheFile, ...fromTheProject, ...fromTheCalendars, ...fromTheWbs, ...fromTheCodes, ...fromTheCodeValues, ...fromTheActivities, ...fromTheRelationships };
