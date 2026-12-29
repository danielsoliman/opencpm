type CpmIssue = `CPM-${number}`;

type CodeEntry =
  | { summary: string; severity?: "warning" }
  | { summary: string; severity?: never; issue: CpmIssue; whatYouSee: string }
  | { summary: string; severity: "limitation"; issue: CpmIssue; whatYouSee: string };

const DOES_NOT_LOAD = "The schedule doesn't load until the line is removed.";
const NOTHING_CALCULATED = "No dates are calculated (`calculated: false`). Complete activities still show their actual dates.";

/** Every diagnostic code, with a one-line summary. A warning carries `severity: "warning"` and a limitation `severity: "limitation"`; an error has no `severity`. A limitation, and an error for something OpenCPM can't do yet, names the CPM issue that tracks it and says what you see meanwhile. Codes are stable: one never changes meaning. */
export const diagnosticCodes = {
  C0101: { summary: "Line doesn't start with `wbs` or an Activity ID" },
  C0102: { summary: "No project file" },
  C0103: { summary: "More than one project file" },
  C0104: { summary: "A project, calendar or code file holds a second block" },
  C0105: { summary: "Unknown property" },
  C0106: { summary: "Property written twice" },
  C0107: { summary: "Indent isn't 4 spaces" },
  C0108: { summary: "Bad string" },
  C0109: { summary: "Required line missing" },
  C0110: { summary: "Property line with no header above" },
  C0201: { summary: "Bad date" },
  C0202: { summary: "Bad time" },
  C0203: { summary: "Bad work time" },
  C0204: { summary: "Bad or reserved identifier, or bad bare word" },
  C0301: { summary: "Unknown calendar" },
  C0302: { summary: "Bad option value" },
  C0303: { summary: "Data date before start", severity: "warning" },
  C0401: { summary: "Duplicate calendar ID" },
  C0402: { summary: "Missing `hours-per-day`" },
  C0403: { summary: "Periods reversed or overlapping" },
  C0404: { summary: "Week has no work" },
  C0405: { summary: "Exception date given twice" },
  C0406: { summary: "Weekday on two lines" },
  C0407: { summary: "`hours-per-day` out of range" },
  C0408: { summary: "Bad weekday or range" },
  C0501: { summary: "Duplicate Activity ID" },
  C0502: { summary: "WBS name given twice" },
  C0503: { summary: "WBS path never named" },
  C0504: { summary: "WBS parent never named" },
  C0505: { summary: "Milestone with a duration, or missing `start`/`finish`" },
  C0506: { summary: "Constraint date missing, or given for `as-late-as-possible`" },
  C0507: { summary: "Unknown activity calendar" },
  C0508: { summary: "Zero-duration activity", severity: "warning" },
  C0509: { summary: "WBS code contains `.` or the `wbs-separator`" },
  C0510: { summary: "Code type twice on one line" },
  C0511: { summary: "Unknown code type on an activity" },
  C0512: { summary: "Unknown code value on an activity" },
  C0513: { summary: "Code value longer than its code's `max-length`" },
  C0514: { summary: "Code defined twice" },
  C0515: { summary: "Value defined twice in one code" },
  C0516: { summary: "Siblings mix `sort-order` and no `sort-order`" },
  C0517: { summary: "Constraint on a level of effort" },
  C0601: { summary: "Unknown predecessor" },
  C0602: { summary: "Activity is its own predecessor" },
  C0603: { summary: "Same predecessor and type twice" },
  C0604: { summary: "Logic loop" },
  C0605: { summary: "No predecessors", severity: "warning" },
  C0606: { summary: "No successors", severity: "warning" },
  C0607: { summary: "Missing or bad relationship type" },
  C0608: { summary: "Level of effort with no relationship to its start or finish", severity: "warning" },
  C0609: { summary: "Level of effort linked to a level of effort", severity: "warning" },
  C0701: { summary: "Progress doesn't fit the type" },
  C0702: { summary: "Actual finish before actual start" },
  C0703: { summary: "Actual date after the data date", severity: "warning" },
  C0704: { summary: "Expected finish where there can't be one" },
  C0705: { summary: "Expected finish isn't after the data date", severity: "warning" },
  C0706: { summary: "Can't finish by the expected finish", severity: "warning" },
  C0707: { summary: "Expected finish on an activity that hasn't started", severity: "warning" },
  C0708: { summary: "Level of effort typed as started on a date that isn't used", severity: "warning" },
  C0801: { summary: "Data doesn't match the input schema" },
  C0802: { summary: "P6 file can't be imported" },
  C0803: { summary: "Calculated dates outside the years 0000 to 9999" },
  C0901: { summary: "Secondary constraints", issue: "CPM-22", whatYouSee: DOES_NOT_LOAD },
  C0902: { summary: "Mandatory constraints", issue: "CPM-22", whatYouSee: DOES_NOT_LOAD },
  C0903: { summary: "Activity notes", issue: "CPM-30", whatYouSee: DOES_NOT_LOAD },
  C0904: { summary: "Comments in `.cpm` files", issue: "CPM-31", whatYouSee: DOES_NOT_LOAD },
  C0910: {
    summary: "Checking level of effort dates against P6",
    severity: "limitation",
    issue: "CPM-20",
    whatYouSee: "`compareWithP6` doesn't compare a level of effort with P6 (`not-compared`). Its dates are calculated.",
  },
  C0911: {
    summary: "As Late As Possible early dates",
    severity: "limitation",
    issue: "CPM-21",
    whatYouSee: "The activity shows late dates only (`late-only`). Its early dates still drive its successors.",
  },
  C0912: {
    summary: "Level of effort tied to As Late As Possible work",
    severity: "limitation",
    issue: "CPM-21",
    whatYouSee: "A level of effort that needs the early dates of an As Late As Possible activity gets no dates (`not-calculated`), and neither does an open one linked to it.",
  },
  C0913: {
    summary: "Longest Path critical activities",
    severity: "limitation",
    issue: "CPM-24",
    whatYouSee: "Dates and float are calculated, but `critical` and the critical path are left out.",
  },
  C0915: { summary: "Actual Dates scheduling", severity: "limitation", issue: "CPM-28", whatYouSee: NOTHING_CALCULATED },
  C0916: { summary: "SS lag from the actual start", severity: "limitation", issue: "CPM-29", whatYouSee: NOTHING_CALCULATED },
  C1002: { summary: "Ignored by P6 Professional", severity: "warning" },
  C1003: { summary: "Written as a Project code", severity: "warning" },
  C1004: { summary: "Holds a character P6 XML can't hold", severity: "warning" },
} as const satisfies Record<`C${number}`, CodeEntry>;

type Codes = typeof diagnosticCodes;
type CodesWithSeverity<S> = { [K in keyof Codes]: Codes[K] extends { severity: S } ? K : never }[keyof Codes];

export type DiagnosticCode = keyof Codes;
export type WarningCode = CodesWithSeverity<"warning">;
export type LimitationCode = CodesWithSeverity<"limitation">;
export type ErrorCode = Exclude<DiagnosticCode, WarningCode | LimitationCode>;

export const DIAGNOSTIC_CODES = Object.keys(diagnosticCodes) as DiagnosticCode[];

function severityOf(code: DiagnosticCode): CodeEntry["severity"] {
  const entry: CodeEntry = diagnosticCodes[code];
  return entry.severity;
}

export const WARNING_CODES = DIAGNOSTIC_CODES.filter((code): code is WarningCode => severityOf(code) === "warning");
export const LIMITATION_CODES = DIAGNOSTIC_CODES.filter((code): code is LimitationCode => severityOf(code) === "limitation");
export const ERROR_CODES = DIAGNOSTIC_CODES.filter((code): code is ErrorCode => severityOf(code) === undefined);
