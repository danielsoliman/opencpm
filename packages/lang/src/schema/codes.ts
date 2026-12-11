type BatIssue = `BAT-${number}`;

type CodeEntry =
  | { summary: string; severity?: "warning" }
  | { summary: string; severity?: never; issue: BatIssue; whatYouSee: string }
  | { summary: string; severity: "limitation"; issue: BatIssue; whatYouSee: string };

const DOES_NOT_LOAD = "The schedule doesn't load until the line is removed.";
const NOTHING_CALCULATED = "No dates are calculated (`calculated: false`). Complete activities still show their actual dates.";

export const diagnosticCodes = {
  B0101: { summary: "Line doesn't start with `wbs` or an Activity ID" },
  B0102: { summary: "No project file" },
  B0103: { summary: "More than one project file" },
  B0104: { summary: "A project or calendar file holds a second block" },
  B0105: { summary: "Unknown property" },
  B0106: { summary: "Property written twice" },
  B0107: { summary: "Indent isn't 4 spaces" },
  B0108: { summary: "Bad string" },
  B0109: { summary: "Required line missing" },
  B0110: { summary: "Property line with no header above" },
  B0201: { summary: "Bad date" },
  B0202: { summary: "Bad time" },
  B0203: { summary: "Bad work time" },
  B0204: { summary: "Bad or reserved identifier, or bad bare word" },
  B0301: { summary: "Unknown calendar" },
  B0302: { summary: "Bad option value" },
  B0303: { summary: "Data date before start", severity: "warning" },
  B0401: { summary: "Duplicate calendar ID" },
  B0402: { summary: "Missing `hours-per-day`" },
  B0403: { summary: "Periods reversed or overlapping" },
  B0404: { summary: "Week has no work" },
  B0405: { summary: "Exception date given twice" },
  B0406: { summary: "Weekday on two lines" },
  B0407: { summary: "`hours-per-day` out of range" },
  B0408: { summary: "Bad weekday or range" },
  B0501: { summary: "Duplicate Activity ID" },
  B0502: { summary: "WBS name given twice" },
  B0503: { summary: "WBS path never named" },
  B0504: { summary: "WBS parent never named" },
  B0505: { summary: "Milestone with a duration, or missing `start`/`finish`" },
  B0506: { summary: "Constraint date missing, or given for `as-late-as-possible`" },
  B0507: { summary: "Unknown activity calendar" },
  B0508: { summary: "Zero-duration activity", severity: "warning" },
  B0509: { summary: "WBS code contains `.` or the `wbs-separator`" },
  B0510: { summary: "Code type twice on one line" },
  B0601: { summary: "Unknown predecessor" },
  B0602: { summary: "Activity is its own predecessor" },
  B0603: { summary: "Same predecessor and type twice" },
  B0604: { summary: "Logic loop" },
  B0605: { summary: "No predecessors", severity: "warning" },
  B0606: { summary: "No successors", severity: "warning" },
  B0607: { summary: "Missing or bad relationship type" },
  B0701: { summary: "Progress doesn't fit the type" },
  B0702: { summary: "Actual finish before actual start" },
  B0703: { summary: "Actual date after the data date", severity: "warning" },
  B0801: { summary: "Data doesn't match the input schema" },
  B0901: { summary: "Secondary constraints", issue: "BAT-22", whatYouSee: DOES_NOT_LOAD },
  B0902: { summary: "Mandatory constraints", issue: "BAT-22", whatYouSee: DOES_NOT_LOAD },
  B0903: { summary: "Activity notes", issue: "BAT-30", whatYouSee: DOES_NOT_LOAD },
  B0904: { summary: "Comments in `.batten` files", issue: "BAT-31", whatYouSee: DOES_NOT_LOAD },
  B0910: {
    summary: "Level of effort dates",
    severity: "limitation",
    issue: "BAT-20",
    whatYouSee: "The activity gets no dates (`not-calculated`), and its relationships are ignored.",
  },
  B0911: {
    summary: "As Late As Possible early dates",
    severity: "limitation",
    issue: "BAT-21",
    whatYouSee: "The activity shows late dates only (`late-only`). Its early dates still drive its successors.",
  },
  B0913: {
    summary: "Longest Path critical activities",
    severity: "limitation",
    issue: "BAT-24",
    whatYouSee: "Dates and float are calculated, but `critical` and the critical path are left out.",
  },
  B0914: { summary: "Retained Logic scheduling", severity: "limitation", issue: "BAT-18", whatYouSee: NOTHING_CALCULATED },
  B0915: { summary: "Actual Dates scheduling", severity: "limitation", issue: "BAT-28", whatYouSee: NOTHING_CALCULATED },
  B0916: { summary: "SS lag from the actual start", severity: "limitation", issue: "BAT-29", whatYouSee: NOTHING_CALCULATED },
} as const satisfies Record<`B${number}`, CodeEntry>;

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
