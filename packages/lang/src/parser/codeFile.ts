import { didYouMean } from "../schema/didYouMean.ts";
import { CODE_PROPERTIES, CODE_SCOPES, SORT_ORDER, YES_NO } from "../schema/keywords.ts";
import { MAX_LENGTH } from "../schema/limits.ts";
import type { ScheduleInput } from "../schema/schedule.ts";
import { readSortOrder } from "./activityFile.ts";
import { bareText, expectEnd, failAt, quotedText, type Fail, type LexedFile, type Line, type Report, type Word } from "./lines.ts";
import { checkLength, isBareWord, readChoice, written } from "./values.ts";

export type ParsedCodeDefinition = NonNullable<ScheduleInput["codes"]>[number];
type ParsedValue = NonNullable<ParsedCodeDefinition["values"]>[number];

const COLOR = /^[0-9A-Fa-f]{6}$/;
const WHOLE_NUMBER = /^\d+$/;
const VALUE_OPTIONS = [SORT_ORDER, "color"] as const;

function readCodeText(word: Word | undefined, what: "code name" | "value", max: number, fail: Fail): string | undefined {
  const quoted = quotedText(word);
  const text = quoted ?? bareText(word);
  if (text === undefined || text === "" || (quoted === undefined && !isBareWord(text))) {
    const example = what === "code name" ? 'code "Work Area"' : 'value "S 1"';
    return fail("C0204", `${word?.raw ?? `A ${what}`} isn't a ${what}: write letters, digits, _ and -, or quote it, like ${example}`);
  }
  return checkLength(text, max, `${what} ${text}`, fail, "C0204");
}

function readMaxLength(word: Word | undefined, fail: Fail): number | undefined {
  const text = written(word);
  const length = Number(text);
  if (text !== undefined && WHOLE_NUMBER.test(text) && length >= 1 && length <= MAX_LENGTH.codeValue) return length;
  return fail("C0302", `${text ?? "Nothing"} isn't a max-length: write a whole number from 1 to ${MAX_LENGTH.codeValue}`);
}

function readColor(word: Word | undefined, fail: Fail): string | undefined {
  const text = written(word);
  if (text !== undefined && COLOR.test(text)) return text;
  return fail("C0302", `${text ?? "Nothing"} isn't a color: write six hex digits with no #, like color 9999FF`);
}

function readValueLine(line: Line, path: string, fail: Fail): ParsedValue | undefined {
  const { words } = line;
  const value = readCodeText(words[1], "value", MAX_LENGTH.codeValue, fail);
  if (value === undefined) return undefined;
  const description = quotedText(words[2]);
  if (description !== undefined) checkLength(description, MAX_LENGTH.codeDescription, "description", fail, "C0108");

  let sortOrder: number | undefined;
  let color: string | undefined;
  for (let at = description === undefined ? 2 : 3; at < words.length; at += 2) {
    const option = VALUE_OPTIONS.find((candidate) => candidate === bareText(words[at]));
    if (option === undefined) {
      const raw = words[at]!.raw;
      return fail("C0105", `${raw} doesn't go on a value line: after the value and its description, write ${VALUE_OPTIONS.join(" or ")}`, didYouMean(raw, VALUE_OPTIONS));
    }
    if (option === SORT_ORDER) {
      if (sortOrder !== undefined) return fail("C0106", `${option} is written twice`);
      sortOrder = readSortOrder(words[at + 1], fail);
      if (sortOrder === undefined) return undefined;
    } else {
      if (color !== undefined) return fail("C0106", `${option} is written twice`);
      color = readColor(words[at + 1], fail);
      if (color === undefined) return undefined;
    }
  }
  return {
    value,
    ...(description !== undefined && { description }),
    ...(sortOrder !== undefined && { sortOrder }),
    ...(color !== undefined && { color }),
    source: { file: path, line: line.line },
  };
}

type SingleProperty = Exclude<(typeof CODE_PROPERTIES)[number], "value">;

export function parseCodeFile(file: LexedFile, report: Report): ParsedCodeDefinition | undefined {
  const [block, ...extra] = file.blocks;
  for (const other of extra) report("C0104", other.header, "A code file holds only one code");
  if (!block) return undefined;

  const headerFail = failAt(report, block.header);
  const name = readCodeText(block.header.words[1], "code name", MAX_LENGTH.codeType, headerFail);
  if (name !== undefined) expectEnd(block.header.words, 2, headerFail, "C0204");

  const seen = new Set<SingleProperty>();
  const values: ParsedValue[] = [];
  const code: Omit<ParsedCodeDefinition, "name" | "values"> = {};
  for (const line of block.properties) {
    const fail = failAt(report, line);
    const keyword = written(line.words[0]) ?? "";
    const property = CODE_PROPERTIES.find((candidate) => candidate === keyword);
    if (property === undefined) {
      fail("C0105", `Unknown property ${keyword}`, didYouMean(keyword, CODE_PROPERTIES));
      continue;
    }
    if (property === "value") {
      const value = readValueLine(line, file.path, fail);
      if (value) values.push(value);
      continue;
    }
    if (seen.has(property)) {
      fail("C0106", `${property} is written twice`);
      continue;
    }
    seen.add(property);
    const word = line.words[1];
    const ended = () => expectEnd(line.words, 2, fail, "C0302");
    switch (property) {
      case "scope": {
        const scope = readChoice(written(word), CODE_SCOPES, "code scope", fail);
        if (scope !== undefined && ended()) code.scope = scope;
        break;
      }
      case "max-length": {
        const maxLength = readMaxLength(word, fail);
        if (maxLength !== undefined && ended()) code.maxLength = maxLength;
        break;
      }
      case "secure": {
        const secure = readChoice(written(word), YES_NO, "secure setting", fail);
        if (secure !== undefined && ended()) code.secure = secure === "yes";
        break;
      }
      case SORT_ORDER: {
        const sortOrder = readSortOrder(word, fail);
        if (sortOrder !== undefined && ended()) code.sortOrder = sortOrder;
        break;
      }
    }
  }

  if (name === undefined) return undefined;
  return { name, ...code, values, source: { file: file.path, line: block.header.line } };
}
