import { projectIdSchema, type CalendarId, type ProjectId } from "../schema/ids.ts";
import { CRITICAL_KINDS, LAG_CALENDARS, OUT_OF_SEQUENCE, PROJECT_PROPERTIES, SS_LAG_FROM, TOTAL_FLOAT, YES_NO } from "../schema/keywords.ts";
import type { Options } from "../schema/schedule.ts";
import type { WorkTimeParts } from "../schema/workTime.ts";
import { bareText, expectEnd, failAt, propertyLines, quotedText, type LexedFile, type Line, type Report } from "./lines.ts";
import { MAX_LENGTH } from "../schema/limits.ts";
import { checkLength, isBareWord, readCalendarId, readChoice, readMoment, readWorkTime, written, type TextMoment } from "./values.ts";

type Critical = { kind: "float-at-most"; threshold: WorkTimeParts } | { kind: "longest-path" };

export type ParsedProject = {
  name: string;
  id: ProjectId;
  start: TextMoment;
  dataDate: TextMoment;
  calendar: CalendarId;
  finishBy?: TextMoment;
  options: Partial<Omit<Options, "outOfSequence" | "critical">> & Pick<Options, "outOfSequence"> & { critical?: Critical };
  wbsSeparator?: string;
  line: number;
};

const REQUIRED = ["id", "start", "data-date", "calendar", "out-of-sequence"] as const;
const WBS_SEPARATOR = /^[^A-Za-z0-9\s"]$/;

type HoursPerDay = (calendar: CalendarId) => number | undefined;

function readName(header: Line, report: Report): string | undefined {
  const fail = failAt(report, header);
  const name = quotedText(header.words[1]);
  if (name === undefined) return fail("C0108", `Write the project's name in quotes: project "Clinic Addition"`);
  return expectEnd(header.words, 2, fail, "C0108") ? checkLength(name, MAX_LENGTH.projectName, "project name", fail, "C0108") : undefined;
}

function readProjectId(line: Line, report: Report): ProjectId | undefined {
  const [, word, ...rest] = line.words;
  const bare = bareText(word);
  const text = quotedText(word) ?? (bare !== undefined && isBareWord(bare) ? bare : undefined);
  const parsed = projectIdSchema.safeParse(text);
  if (parsed.success && rest.length === 0) return parsed.data;
  report("C0108", line, "Write the project ID as one word, or in quotes, 1 to 40 characters: id 2586");
  return undefined;
}

const article = (word: string) => (/^[aeiou]/.test(word) ? "an" : "a");

function readOption<const T extends readonly string[]>(keyword: string, choices: T, line: Line, report: Report): T[number] | undefined {
  const fail = failAt(report, line);
  const value = readChoice(written(line.words[1]), choices, `${keyword} value`, fail);
  return value !== undefined && expectEnd(line.words, 2, fail, "C0302") ? value : undefined;
}

function readMomentLine(line: Line, report: Report): TextMoment | undefined {
  const fail = failAt(report, line);
  const read = readMoment(line.words, 1, fail);
  return read && expectEnd(line.words, read.next, fail, "C0202") ? read.moment : undefined;
}

function readCritical(line: Line, report: Report, hoursPerDay: number | undefined): Critical | undefined {
  const fail = failAt(report, line);
  const kind = readChoice(written(line.words[1]), CRITICAL_KINDS, "critical value", fail);
  if (kind === "longest-path") return expectEnd(line.words, 2, fail, "C0302") ? { kind } : undefined;
  if (kind === undefined) return undefined;
  const threshold = readWorkTime(written(line.words[2]), fail, hoursPerDay);
  return threshold && expectEnd(line.words, 3, fail, "C0203") ? { kind, threshold } : undefined;
}

function readWbsSeparator(line: Line, report: Report): string | undefined {
  const fail = failAt(report, line);
  const value = quotedText(line.words[1]) ?? written(line.words[1]);
  if (value === undefined || !WBS_SEPARATOR.test(value)) {
    return fail("C0302", `The WBS separator is one character other than a letter, digit, space or "`);
  }
  return expectEnd(line.words, 2, fail, "C0302") ? value : undefined;
}

export function parseProjectFile(file: LexedFile, report: Report, hoursPerDay: HoursPerDay): ParsedProject | undefined {
  const [block, ...extra] = file.blocks;
  for (const other of extra) report("C0104", other.header, "A project file holds only the project block");
  if (!block) return undefined;

  const name = readName(block.header, report);
  const lines = propertyLines(block.properties, PROJECT_PROPERTIES, report);
  for (const keyword of REQUIRED) {
    if (!lines.has(keyword)) report("C0109", block.header, `The project needs ${article(keyword)} ${keyword} line`);
  }

  const optional = <T>(keyword: (typeof PROJECT_PROPERTIES)[number], read: (line: Line) => T | undefined): T | undefined => {
    const found = lines.get(keyword);
    return found ? read(found) : undefined;
  };
  const option = <const T extends readonly string[]>(keyword: (typeof PROJECT_PROPERTIES)[number], choices: T) =>
    optional(keyword, (found) => readOption(keyword, choices, found, report));

  const calendar = optional("calendar", (found) => {
    const fail = failAt(report, found);
    const id = readCalendarId(written(found.words[1]), fail);
    return id && expectEnd(found.words, 2, fail, "C0204") ? id : undefined;
  });
  const id = optional("id", (found) => readProjectId(found, report));
  const projectHours = calendar === undefined ? undefined : hoursPerDay(calendar);
  const start = optional("start", (found) => readMomentLine(found, report));
  const dataDate = optional("data-date", (found) => readMomentLine(found, report));
  const finishBy = optional("finish-by", (found) => readMomentLine(found, report));
  const outOfSequence = option("out-of-sequence", OUT_OF_SEQUENCE);
  const lagCalendar = option("lag-calendar", LAG_CALENDARS);
  const ssLagFrom = option("ss-lag-from", SS_LAG_FROM);
  const totalFloat = option("total-float", TOTAL_FLOAT);
  const critical = optional("critical", (found) => readCritical(found, report, projectHours));
  const openEnds = option("open-ends-critical", YES_NO);
  const wbsSeparator = optional("wbs-separator", (found) => readWbsSeparator(found, report));

  if (name === undefined || id === undefined || start === undefined || dataDate === undefined || calendar === undefined || outOfSequence === undefined) return undefined;
  return {
    name,
    id,
    start,
    dataDate,
    calendar,
    ...(finishBy && { finishBy }),
    options: {
      outOfSequence,
      ...(lagCalendar && { lagCalendar }),
      ...(ssLagFrom && { ssLagFrom }),
      ...(totalFloat && { totalFloat }),
      ...(critical && { critical }),
      ...(openEnds && { openEndsCritical: openEnds === "yes" }),
    },
    ...(wbsSeparator && { wbsSeparator }),
    line: block.header.line,
  };
}
