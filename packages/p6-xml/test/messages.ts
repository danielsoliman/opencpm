import type { ErrorCode } from "@opencpm/lang";
import { activity, element, p6, PROJECT_DEFAULTS, relationship, wbs, type Fields } from "./p6File.ts";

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

export type Message = FileMessage | ProjectMessage;

export type Expected = { readonly xml: string; readonly code: ErrorCode; readonly place: string; readonly message: string };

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

export const MESSAGES: Readonly<Record<Message, Expected>> = { ...fromTheFile, ...fromTheProject };
