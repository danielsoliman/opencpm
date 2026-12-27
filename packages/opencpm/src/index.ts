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
  LagMinutes,
  LocalDate,
  LocalDateTime,
  Predecessor,
  Project,
  Schedule,
  ScheduleInput,
  SourceFile,
  WbsCode,
  WbsNode,
  WbsRollup,
} from "@opencpm/lang";
export { exportP6Xml, importP6Xml, summarizeNotRead } from "@opencpm/p6-xml";
export type {
  CpmIssue,
  ExportResult,
  ImportResult,
  NotRead,
  NotReadGroup,
  NotReadSummary,
  P6Activity,
  P6ObjectId,
  P6Read,
  RecordedLimitation,
  ShortenedId,
  ShortenedName,
  StoredDates,
  WarningDiagnostic,
} from "@opencpm/p6-xml";
export { readProjectFolder } from "./readProjectFolder.ts";

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
