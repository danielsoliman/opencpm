import { diagnosticCodes } from "../schema/codes.ts";
import { RESERVED_WBS_CODE_PROBLEM, type ActivityId, type CalendarId } from "../schema/ids.ts";
import {
  ACTIVITY_PROPERTIES,
  CONSTRAINT_KINDS,
  RELATIONSHIP_TYPES,
  RESERVED_WBS_CODE,
  SORT_ORDER,
  type DatedConstraintKind,
  type RelationshipType,
} from "../schema/keywords.ts";
import { MAX_LENGTH } from "../schema/limits.ts";
import type { Source } from "../schema/schedule.ts";
import type { WorkTimeParts } from "../schema/workTime.ts";
import {
  bareText,
  expectEnd,
  failAt,
  propertyLines,
  quotedText,
  type Block,
  type Fail,
  type LexedFile,
  type Line,
  type Part,
  type Report,
  type RetiredProperty,
  type Word,
} from "./lines.ts";
import { checkLength, isBareWord, readActivityId, readCalendarId, readChoice, readMoment, readWorkTime, written, type TextMoment } from "./values.ts";

type NotStarted = { status: "not-started"; expectedFinish?: TextMoment };
type WorkLeft = { remaining: WorkTimeParts } | { expectedFinish: TextMoment };
type Complete = { status: "complete"; actualStart: TextMoment; actualFinish: TextMoment };

type Header = { kind: "activity"; duration: WorkTimeParts } | { kind: "milestone"; edge: "start" | "finish" } | { kind: "level-of-effort" };

export type ParsedConstraint = { kind: DatedConstraintKind; at: TextMoment } | { kind: "as-late-as-possible" };

export type ParsedKind =
  | { kind: "activity"; duration: WorkTimeParts; constraint?: ParsedConstraint; progress: NotStarted | ({ status: "in-progress"; actualStart: TextMoment } & WorkLeft) | Complete }
  | { kind: "milestone"; edge: "start" | "finish"; constraint?: ParsedConstraint; progress: NotStarted | { status: "complete"; at: TextMoment } }
  | { kind: "level-of-effort"; constraint?: never; progress: { status: "not-started" } | { status: "in-progress"; actualStart: TextMoment } | Complete };

export type ParsedLag = { negative: boolean; time: WorkTimeParts };
export type ParsedPredecessor = { id: ActivityId; type: RelationshipType; lag?: ParsedLag };
export type ParsedCode = { type: string; value: string };

export type ParsedActivity = ParsedKind & {
  id: ActivityId;
  name: string;
  wbs: string[];
  calendar?: CalendarId;
  predecessors: ParsedPredecessor[];
  codes: ParsedCode[];
  source: Source;
};

export type ParsedWbsNode = { path: string[]; name: string; sortOrder?: number; source: Source };
export type ParsedWbsReference = { path: string[]; source: Source };
export type ParsedActivityFile = { wbs: ParsedWbsNode[]; emptyReferences: ParsedWbsReference[]; activities: ParsedActivity[] };

export type HoursPerDay = (calendar: CalendarId | undefined) => number | undefined;

type ActivityProperty = (typeof ACTIVITY_PROPERTIES)[number];

const notYet = (code: "C0901" | "C0902" | "C0903", what: string) => `${what} can't be written yet (${diagnosticCodes[code].issue})`;

const RETIRED: Readonly<Record<string, RetiredProperty>> = {
  predecessors: { code: "C0105", message: "predecessors is written preds", suggestion: "preds" },
  note: { code: "C0903", message: notYet("C0903", "Activity notes") },
  "secondary-constraint": { code: "C0901", message: notYet("C0901", "Secondary constraints") },
};

const PROGRESS_FORMS: Record<Header["kind"], string> = {
  activity: "progress started <date> remaining <work time>, progress started <date> expected-finish <date>, or progress complete <start> <finish>",
  milestone: "progress complete <date>",
  "level-of-effort": "progress started <date>, or progress complete <start> <finish>",
};

const STARTS_LIKE_AN_ID = /^[A-Za-z0-9]/;
const LAGGED_TYPE = /^(FS|SS|FF|SF)(?:([+-])(.*))?$/;

function readHeader(header: Line, fail: Fail, hours: number | undefined): Header | undefined {
  const [first, second, ...rest] = header.words.slice(2).map(written);
  if (first === undefined) {
    return fail("C0203", "Write the activity type after the name: a duration like 5d, milestone start, milestone finish or level-of-effort");
  }
  if (first === "milestone") {
    if ((second === "start" || second === "finish") && rest.length === 0) return { kind: "milestone", edge: second };
    return fail("C0505", second === undefined ? "Write milestone start or milestone finish" : "A milestone has no duration: write milestone start or milestone finish");
  }
  if (first === "level-of-effort") return expectEnd(header.words, 3, fail, "C0203") ? { kind: first } : undefined;
  const duration = readWorkTime(first, fail, hours);
  if (duration === undefined) return undefined;
  if (second === "milestone") return fail("C0505", "A milestone has no duration: write milestone start or milestone finish");
  return expectEnd(header.words, 3, fail, "C0203") ? { kind: "activity", duration } : undefined;
}

function readPredecessors(line: Line, fail: Fail): ParsedPredecessor[] | undefined {
  const words = line.words.slice(1);
  if (words.some((word) => word.parts.some((part) => part.quoted))) return fail("C0204", "Activity IDs in preds aren't quoted");
  const items = words
    .map((word) => word.raw)
    .join(" ")
    .split(",")
    .map((item) => item.trim().split(/\s+/).filter((token) => token !== ""));
  const predecessors: ParsedPredecessor[] = [];
  for (const [idText, typeText, ...extra] of items) {
    if (idText === undefined) return fail("C0607", "Each item in preds is an Activity ID and a type, like preds A1 FS, A2 SS+5d");
    const id = readActivityId(idText, fail);
    if (id === undefined) return undefined;
    if (typeText === undefined) return fail("C0607", `Write the relationship type after ${id}: FS, SS, FF or SF`);
    const match = LAGGED_TYPE.exec(typeText);
    const type = RELATIONSHIP_TYPES.find((candidate) => candidate === match?.[1]);
    if (!match || type === undefined) return fail("C0607", `${typeText} isn't a relationship type: write FS, SS, FF or SF, then any lag, like SS+5d`);
    if (extra.length > 0) return fail("C0607", `Write the type and lag with no spaces, like ${id} SS+5d`);
    if (match[2] === undefined) {
      predecessors.push({ id, type });
      continue;
    }
    const time = readWorkTime(match[3], fail);
    if (time === undefined) return undefined;
    predecessors.push({ id, type, lag: { negative: match[2] === "-", time } });
  }
  return predecessors;
}

function readConstraint(line: Line, fail: Fail): ParsedConstraint | undefined {
  const kindText = written(line.words[1]);
  if (kindText === "mandatory-start" || kindText === "mandatory-finish") return fail("C0902", notYet("C0902", "Mandatory constraints"));
  const kind = readChoice(kindText, CONSTRAINT_KINDS, "constraint kind", fail);
  if (kind === undefined) return undefined;
  if (kind === "as-late-as-possible") return line.words.length > 2 ? fail("C0506", "as-late-as-possible takes no date") : { kind };
  if (line.words.length <= 2) return fail("C0506", `${kind} needs a date`);
  const read = readMoment(line.words, 2, fail);
  return read && expectEnd(line.words, read.next, fail, "C0202") ? { kind, at: read.moment } : undefined;
}

function codeWord(parts: readonly Part[]): string | undefined {
  const [part, ...more] = parts;
  if (part === undefined || more.length > 0) return undefined;
  return part.quoted || isBareWord(part.text) ? part.text : undefined;
}

function readCode(word: Word, fail: Fail): ParsedCode | undefined {
  const left: Part[] = [];
  const right: Part[] = [];
  let seenEquals = false;
  for (const part of word.parts) {
    const at = part.quoted || seenEquals ? -1 : part.text.indexOf("=");
    if (at === -1) {
      (seenEquals ? right : left).push(part);
      continue;
    }
    seenEquals = true;
    if (at > 0) left.push({ quoted: false, text: part.text.slice(0, at) });
    if (at < part.text.length - 1) right.push({ quoted: false, text: part.text.slice(at + 1) });
  }
  const type = codeWord(left);
  const value = codeWord(right);
  if (!seenEquals || type === undefined || type === "" || value === undefined || value === "") {
    return fail("C0204", `${word.raw} isn't a code: write type=value, quoting anything that isn't letters, digits, _ and -, like Area="North Lot"`);
  }
  return {
    type: checkLength(type, MAX_LENGTH.codeType, `code ${type}`, fail, "C0204"),
    value: checkLength(value, MAX_LENGTH.codeValue, `value ${value}`, fail, "C0204"),
  };
}

function readCodes(line: Line, fail: Fail): ParsedCode[] | undefined {
  if (line.words.length < 2) return fail("C0204", "codes needs at least one type=value, like codes Phase=Site");
  const codes: ParsedCode[] = [];
  for (const word of line.words.slice(1)) {
    const code = readCode(word, fail);
    if (code === undefined) return undefined;
    if (codes.some((other) => other.type === code.type)) return fail("C0510", `Code type ${code.type} is given twice`);
    codes.push(code);
  }
  return codes;
}

function readDates(words: readonly Word[], fail: Fail): TextMoment[] | undefined {
  const dates: TextMoment[] = [];
  for (let at = 0; at < words.length; ) {
    const read = readMoment(words, at, fail);
    if (read === undefined) return undefined;
    dates.push(read.moment);
    at = read.next;
  }
  return dates;
}

const DATE_OR_TIME = /^(?:\d{4}-\d{2}-\d{2}|\d+:\d+)$/;

const LEVEL_OF_EFFORT_HAS_NO_EXPECTED_FINISH = "A level of effort can't have an expected finish";

type ProgressWords = { status: "started" | "complete"; dates: TextMoment[]; left?: WorkLeft };

function readExpectedFinish(words: readonly Word[], at: number, fail: Fail, extraWords: "C0202" | "C0701"): { expectedFinish: TextMoment } | undefined {
  const read = readMoment(words, at, fail);
  return read && expectEnd(words, read.next, fail, extraWords) ? { expectedFinish: read.moment } : undefined;
}

function readRemaining(words: readonly Word[], at: number, fail: Fail, hours: number | undefined): WorkLeft | undefined {
  const remaining = readWorkTime(written(words[at]), fail, hours);
  return remaining !== undefined && expectEnd(words, at + 1, fail, "C0701") ? { remaining } : undefined;
}

function readProgressWords(line: Line, id: string, kind: Header["kind"], fail: Fail, wrong: () => undefined, hours: number | undefined): ProgressWords | undefined {
  const { words } = line;
  const status = written(words[1]);
  if (status !== "started" && status !== "complete") return wrong();
  if (status === "started" && kind === "milestone") return wrong();
  const find = (keyword: string) => words.findIndex((word, i) => i > 1 && bareText(word) === keyword);
  const remainingAt = find("remaining");
  const expectedFinishAt = find("expected-finish");
  if (expectedFinishAt !== -1 && kind === "level-of-effort") return fail("C0704", LEVEL_OF_EFFORT_HAS_NO_EXPECTED_FINISH);
  const leftAt = Math.max(remainingAt, expectedFinishAt);
  if ((leftAt !== -1) !== (status === "started" && kind === "activity")) return wrong();
  if (remainingAt !== -1 && expectedFinishAt !== -1) return fail("C0701", `${id} has a remaining duration and an expected finish. Keep one.`);
  const dateWords = leftAt === -1 ? words.slice(2) : words.slice(2, leftAt);
  if (!dateWords.every((word) => DATE_OR_TIME.test(written(word) ?? ""))) return wrong();
  const dates = readDates(dateWords, fail);
  if (dates === undefined) return undefined;
  if (leftAt === -1) return { status, dates };
  const left = leftAt === remainingAt ? readRemaining(words, leftAt + 1, fail, hours) : readExpectedFinish(words, leftAt + 1, fail, "C0701");
  return left && { status, dates, left };
}

function withProgress(header: Header, id: string, line: Line | undefined, report: Report, hours: number | undefined): ParsedKind | undefined {
  if (line === undefined) return { ...header, progress: { status: "not-started" } };
  const fail = failAt(report, line);
  const wrong = () => fail("C0701", `Progress on ${header.kind === "activity" ? "an" : "a"} ${header.kind} is written ${PROGRESS_FORMS[header.kind]}`);
  const read = readProgressWords(line, id, header.kind, fail, wrong, hours);
  if (read === undefined) return undefined;
  const [first, second, ...more] = read.dates;
  const one = first !== undefined && second === undefined ? first : undefined;
  const two = first !== undefined && second !== undefined && more.length === 0 ? { actualStart: first, actualFinish: second } : undefined;

  switch (header.kind) {
    case "activity":
      if (read.status === "started" && one && read.left) return { ...header, progress: { status: "in-progress", actualStart: one, ...read.left } };
      if (read.status === "complete" && two) return { ...header, progress: { status: "complete", ...two } };
      return wrong();
    case "milestone":
      if (read.status === "complete" && one) return { ...header, progress: { status: "complete", at: one } };
      return wrong();
    case "level-of-effort":
      if (read.status === "started" && one) return { ...header, progress: { status: "in-progress", actualStart: one } };
      if (read.status === "complete" && two) return { ...header, progress: { status: "complete", ...two } };
      return wrong();
  }
}

function withExpectedFinish(typed: ParsedKind, id: string, line: Line | undefined, report: Report): ParsedKind | undefined {
  if (line === undefined) return typed;
  const fail = failAt(report, line);
  if (typed.kind === "level-of-effort") return fail("C0704", LEVEL_OF_EFFORT_HAS_NO_EXPECTED_FINISH);
  if (typed.progress.status === "in-progress") return fail("C0704", `${id} has started: write its expected finish on the progress line`);
  if (typed.progress.status === "complete") return fail("C0704", `${id} is complete: remove its expected-finish line`);
  const read = readExpectedFinish(line.words, 1, fail, "C0202");
  return read && { ...typed, progress: { status: "not-started", ...read } };
}

function ignoredExpectedFinish(typed: ParsedKind, constraint: ParsedConstraint | undefined): { on: ActivityProperty; instead: string } | undefined {
  if (constraint?.kind !== "as-late-as-possible" || !("expectedFinish" in typed.progress)) return undefined;
  return typed.progress.status === "in-progress"
    ? { on: "progress", instead: "Write its remaining duration." }
    : { on: "expected-finish", instead: "Remove its expected-finish line." };
}

function parseActivity(block: Block, wbs: string[], path: string, report: Report, hoursPerDay: HoursPerDay): ParsedActivity | undefined {
  const { header } = block;
  const fail = failAt(report, header);
  const id = readActivityId(written(header.words[0]), fail);
  const name = quotedText(header.words[1]);
  if (id !== undefined && name === undefined) fail("C0108", `Write the activity's name in quotes: ${id} "Pour Footings" 5d`);
  if (name !== undefined) checkLength(name, MAX_LENGTH.activityName, "activity name", fail, "C0108");

  const lines = propertyLines(block.properties, ACTIVITY_PROPERTIES, report, RETIRED);
  let broken = false;
  const read = <T>(keyword: ActivityProperty, parse: (line: Line, fail: Fail) => T | undefined): T | undefined => {
    const line = lines.get(keyword);
    if (line === undefined) return undefined;
    const value = parse(line, failAt(report, line));
    if (value === undefined) broken = true;
    return value;
  };

  const calendar = read("calendar", (line, lineFail) => {
    const found = readCalendarId(written(line.words[1]), lineFail);
    return found !== undefined && expectEnd(line.words, 2, lineFail, "C0204") ? found : undefined;
  });
  const hours = hoursPerDay(calendar);
  const kind = name === undefined ? undefined : readHeader(header, fail, hours);
  const predecessors = read("preds", readPredecessors);
  const named = id ?? "This activity";
  const constraint = read("constraint", (line, lineFail) =>
    kind?.kind === "level-of-effort"
      ? lineFail("C0517", `${named} is a level of effort, so it can't have a constraint: its dates come from its relationships. Remove its constraint line.`)
      : readConstraint(line, lineFail),
  );
  const codes = read("codes", readCodes);
  const progressed = kind && withProgress(kind, named, lines.get("progress"), report, hours);
  const typed = progressed && withExpectedFinish(progressed, named, lines.get("expected-finish"), report);

  if (broken || id === undefined || name === undefined || typed === undefined) return undefined;
  const ignored = ignoredExpectedFinish(typed, constraint);
  if (ignored) return failAt(report, lines.get(ignored.on) ?? header)("C0704", `${id} is as late as possible, so it can't have an expected finish: P6 ignores it. ${ignored.instead}`);
  const constrained = typed.kind === "level-of-effort" || constraint === undefined ? typed : { ...typed, constraint };
  return {
    ...constrained,
    id,
    name,
    wbs,
    ...(calendar !== undefined && { calendar }),
    predecessors: predecessors ?? [],
    codes: codes ?? [],
    source: { file: path, line: header.line },
  };
}

type WbsToken = { dot: true } | { code: string; quoted: boolean };

function readWbsPath(word: Word | undefined, fail: Fail): string[] | undefined {
  if (word === undefined) return fail("C0204", "wbs needs a path, like wbs SITE.UTIL");
  const tokens: WbsToken[] = word.parts.flatMap((part): WbsToken[] =>
    part.quoted
      ? [{ code: part.text, quoted: true }]
      : part.text
          .split(/(\.)/)
          .filter((piece) => piece !== "")
          .map((piece) => (piece === "." ? { dot: true } : { code: piece, quoted: false })),
  );
  const codes: string[] = [];
  const problem = `${word.raw} isn't a WBS path: join codes with ., quoting any code that isn't letters, digits, _ and -`;
  for (const [i, token] of tokens.entries()) {
    const wantCode = i % 2 === 0;
    if (wantCode !== "code" in token) return fail("C0204", problem);
    if ("code" in token) {
      if (token.code === "" || (!token.quoted && !isBareWord(token.code))) return fail("C0204", problem);
      if (token.code === RESERVED_WBS_CODE) return fail("C0204", RESERVED_WBS_CODE_PROBLEM);
      codes.push(checkLength(token.code, MAX_LENGTH.wbsCode, `WBS code ${token.code}`, fail, "C0204"));
    }
  }
  return tokens.length % 2 === 1 ? codes : fail("C0204", problem);
}

const WHOLE_NUMBER = /^-?\d+$/;

export function readSortOrder(word: Word | undefined, fail: Fail): number | undefined {
  const text = written(word);
  if (text !== undefined && WHOLE_NUMBER.test(text) && Number.isSafeInteger(Number(text))) return Number(text);
  return fail("C0302", `${text ?? "Nothing"} isn't a sort order: write a whole number, like ${SORT_ORDER} 10`);
}

type WbsLine = { path: string[] } | { path: string[]; name: string; sortOrder?: number };

function readWbsLine(line: Line, report: Report): WbsLine | undefined {
  const fail = failAt(report, line);
  const [, pathWord, nameWord, sortOrderWord, numberWord] = line.words;
  const path = readWbsPath(pathWord, fail);
  if (path === undefined || pathWord === undefined) return undefined;
  if (nameWord === undefined) return { path };
  if (bareText(nameWord) === SORT_ORDER) return fail("C0105", `${SORT_ORDER} goes on the line that names ${pathWord.raw}`);
  const name = quotedText(nameWord);
  if (name === undefined) return fail("C0108", `Write the WBS name in quotes, like wbs ${pathWord.raw} "Sitework"`);
  if (bareText(sortOrderWord) !== SORT_ORDER) {
    return expectEnd(line.words, 3, fail, "C0108") ? { path, name: checkLength(name, MAX_LENGTH.wbsName, "WBS name", fail, "C0108") } : undefined;
  }
  const sortOrder = readSortOrder(numberWord, fail);
  if (sortOrder === undefined || !expectEnd(line.words, 5, fail, "C0302")) return undefined;
  return { path, name: checkLength(name, MAX_LENGTH.wbsName, "WBS name", fail, "C0108"), sortOrder };
}

const isProperty = (word: string) => ACTIVITY_PROPERTIES.some((property) => property === word);

export function parseActivityFile(file: LexedFile, report: Report, hoursPerDay: HoursPerDay): ParsedActivityFile {
  const wbs: ParsedWbsNode[] = [];
  const activities: ParsedActivity[] = [];
  const emptyReferences: ParsedWbsReference[] = [];
  let current: string[] = [];
  let pending: ParsedWbsReference | undefined;

  for (const block of file.blocks) {
    const { header } = block;
    const first = bareText(header.words[0]);
    if (first === "wbs") {
      if (pending) emptyReferences.push(pending);
      pending = undefined;
      for (const property of block.properties) report("C0110", property, "A wbs line takes no property lines");
      const node = readWbsLine(header, report);
      if (node === undefined) continue;
      current = node.path;
      const source = { file: file.path, line: header.line };
      if ("name" in node) wbs.push({ ...node, source });
      else pending = { path: node.path, source };
      continue;
    }
    if (first === "code" && header.words.length <= 2) {
      report("C0101", header, "A code goes in its own file: start a new file with this code line");
      continue;
    }
    if (first !== undefined && isProperty(first) && quotedText(header.words[1]) === undefined) {
      report("C0101", header, `${first} is a property line: indent it 4 spaces under its activity`);
      continue;
    }
    if (first !== undefined && !STARTS_LIKE_AN_ID.test(first)) {
      report("C0101", header, "A line starts with wbs or an Activity ID");
      continue;
    }
    pending = undefined;
    const activity = parseActivity(block, current, file.path, report, hoursPerDay);
    if (activity) activities.push(activity);
  }
  if (pending) emptyReferences.push(pending);
  return { wbs, emptyReferences, activities };
}
