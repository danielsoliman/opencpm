import type { ActivityType, Calendar, CodeDefinition, ConstraintKind, Options, PROGRESS_STATUSES, RelationshipType, Weekday, YES_NO } from "@opencpm/lang";
import { P6FileError, type Problem } from "./p6FileError.ts";

type Spellings<Word extends string> = Readonly<Record<Word, string>>;

export const OUT_OF_SEQUENCE: Spellings<Options["outOfSequence"]> = {
  "progress-override": "Progress Override",
  "retained-logic": "Retained Logic",
  "actual-dates": "Actual Dates",
};

export const LAG_CALENDAR: Spellings<Options["lagCalendar"]> = {
  predecessor: "Predecessor Activity Calendar",
  successor: "Successor Activity Calendar",
  "24-hour": "24 Hour Calendar",
  "project-default": "Project Default Calendar",
};

export const SS_LAG_FROM: Spellings<Options["ssLagFrom"]> = { "early-start": "1", "actual-start": "0" };

export const TOTAL_FLOAT: Spellings<Options["totalFloat"]> = {
  start: "Start Float = Late Start - Early Start",
  finish: "Finish Float = Late Finish - Early Finish",
  smallest: "Smallest of Start Float and Finish Float",
};

export const CRITICAL: Spellings<Options["critical"]["kind"]> = { "longest-path": "Longest Path", "float-at-most": "Critical Float" };

export const CALENDAR_SCOPE: Spellings<Calendar["scope"]> = { global: "Global", project: "Project" };

export const CODE_SCOPE: Spellings<CodeDefinition["scope"]> = { global: "Global", eps: "EPS", project: "Project" };

export const SECURE: Spellings<(typeof YES_NO)[number]> = { yes: "1", no: "0" };

export const RELATIONSHIP_TYPE: Spellings<RelationshipType> = {
  FS: "Finish to Start",
  SS: "Start to Start",
  FF: "Finish to Finish",
  SF: "Start to Finish",
};

export const CONSTRAINT: Spellings<ConstraintKind> = {
  "start-on": "Start On",
  "start-on-or-before": "Start On or Before",
  "start-on-or-after": "Start On or After",
  "finish-on": "Finish On",
  "finish-on-or-before": "Finish On or Before",
  "finish-on-or-after": "Finish On or After",
  "as-late-as-possible": "As Late As Possible",
};

export const WEEKDAY: Spellings<Weekday> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};

export const ACTIVITY_TYPE: Spellings<ActivityType> = {
  activity: "Task Dependent",
  "milestone start": "Start Milestone",
  "milestone finish": "Finish Milestone",
  "level-of-effort": "Level of Effort",
};

export const ACTIVITY_STATUS: Spellings<(typeof PROGRESS_STATUSES)[number]> = {
  "not-started": "Not Started",
  "in-progress": "In Progress",
  complete: "Completed",
};

export function fromP6<const Word extends string>(table: Spellings<Word>, spelling: string, problem: () => Problem): Word {
  for (const word in table) if (table[word] === spelling) return word;
  throw new P6FileError(problem());
}
