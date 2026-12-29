import { main } from "./main.ts";

export { calculate, diagnosticCodes, formatWorkTime, parseProject, readSchedule, VERSION, writeProject } from "@opencpm/lang";
export type {
  Activity,
  ActivityId,
  ActivityResult,
  Calendar,
  CalendarId,
  Calculated,
  Constraint,
  Diagnostic,
  Driver,
  DurationMinutes,
  Durations,
  FinishSetBy,
  LagMinutes,
  LinkedLevelOfEffort,
  LocalDate,
  LocalDateTime,
  Predecessor,
  Project,
  Schedule,
  ScheduleInput,
  SourceFile,
  StartSetBy,
  WbsCode,
  WbsNode,
  WbsRollup,
} from "@opencpm/lang";
export { compareWithP6, exportP6Xml, importP6Xml, summarizeNotRead } from "@opencpm/p6-xml";
export type {
  ConstraintLeftOut,
  CpmIssue,
  ExpectedFinishLeftOut,
  ExportResult,
  ImportResult,
  NotComparedReason,
  NotRead,
  NotReadGroup,
  NotReadSummary,
  P6Activity,
  P6Comparison,
  P6Conflict,
  P6Difference,
  P6ObjectId,
  P6Read,
  RecordedLimitation,
  ShortenedName,
  StoredDates,
  StoredDurations,
  WarningDiagnostic,
} from "@opencpm/p6-xml";
export { readProjectFolder } from "./readProjectFolder.ts";

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
