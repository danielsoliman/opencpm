export const ACTIVITY_TYPES = ["activity", "milestone start", "milestone finish", "level-of-effort"] as const;

export const ACTIVITY_KINDS = ["activity", "milestone", "level-of-effort"] as const;
export const MILESTONE_EDGES = ["start", "finish"] as const;

export const DATED_CONSTRAINT_KINDS = [
  "start-on",
  "start-on-or-before",
  "start-on-or-after",
  "finish-on",
  "finish-on-or-before",
  "finish-on-or-after",
] as const;
export const CONSTRAINT_KINDS = [...DATED_CONSTRAINT_KINDS, "as-late-as-possible"] as const;

export const RELATIONSHIP_TYPES = ["FS", "SS", "FF", "SF"] as const;

export const OUT_OF_SEQUENCE = ["progress-override", "retained-logic", "actual-dates"] as const;
export const LAG_CALENDARS = ["predecessor", "successor", "24-hour", "project-default"] as const;
export const SS_LAG_FROM = ["early-start", "actual-start"] as const;
export const TOTAL_FLOAT = ["start", "finish", "smallest"] as const;
export const CRITICAL_KINDS = ["float-at-most", "longest-path"] as const;
export const YES_NO = ["yes", "no"] as const;

export const PROGRESS_STATUSES = ["not-started", "in-progress", "complete"] as const;
export const PROGRESS_WORDS = ["started", "remaining", "expected-finish", "complete"] as const;

export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export const EXCEPTION_KINDS = ["holiday", "work"] as const;
export const CALENDAR_SCOPES = ["global", "project"] as const;
export const CODE_SCOPES = ["global", "eps", "project"] as const;

export const SORT_ORDER = "sort-order";

export const RESERVED_WORDS = ["project", "calendar", "code", "wbs"] as const;
export const RESERVED_WBS_CODE = "node_modules";

export const PROJECT_PROPERTIES = [
  "id",
  "start",
  "data-date",
  "calendar",
  "finish-by",
  "out-of-sequence",
  "lag-calendar",
  "ss-lag-from",
  "total-float",
  "critical",
  "open-ends-critical",
  "wbs-separator",
] as const;
export const CALENDAR_PROPERTIES = ["scope", "hours-per-day", ...EXCEPTION_KINDS] as const;
export const CODE_PROPERTIES = ["scope", "max-length", "secure", SORT_ORDER, "value"] as const;
export const ACTIVITY_PROPERTIES = ["preds", "constraint", "calendar", "progress", "expected-finish", "codes"] as const;

export type ActivityType = (typeof ACTIVITY_TYPES)[number];
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
export type ConstraintKind = (typeof CONSTRAINT_KINDS)[number];
export type DatedConstraintKind = (typeof DATED_CONSTRAINT_KINDS)[number];
export type RelationshipType = (typeof RELATIONSHIP_TYPES)[number];
export type Weekday = (typeof WEEKDAYS)[number];
