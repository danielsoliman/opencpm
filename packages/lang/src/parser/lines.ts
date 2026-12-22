import { z } from "zod";
import type { ErrorCode } from "../schema/codes.ts";
import type { ErrorDiagnostic } from "../schema/diagnostic.ts";
import { diagnosticCodes } from "../schema/codes.ts";
import { didYouMean } from "../schema/didYouMean.ts";

/** The shape of the files `parseProject` takes: a list of `SourceFile`. */
export const sourceFilesSchema = z.array(z.object({ path: z.string(), source: z.string() }));

/** One `.cpm` file: `path` names it in diagnostics, `source` is its text. */
export type SourceFile = z.output<typeof sourceFilesSchema>[number];

export type Part = { quoted: boolean; text: string };
export type Word = { parts: readonly Part[]; raw: string };
export type Line = { line: number; text: string; words: readonly Word[] };
export type Block = { header: Line; properties: Line[] };
export type FileKind = "project" | "calendar" | "code" | "activities";
export type LexedFile = { path: string; kind: FileKind; blocks: Block[] };

export type Report = (code: ErrorCode, at: Line, message: string, suggestion?: string) => void;
export type Fail = (code: ErrorCode, message: string, suggestion?: string) => undefined;

export const failAt =
  (report: Report, at: Line): Fail =>
  (code, message, suggestion) => {
    report(code, at, message, suggestion);
    return undefined;
  };

export function reportInto(diagnostics: ErrorDiagnostic[], path: string): Report {
  return (code, at, message, suggestion) =>
    diagnostics.push({ code, where: { file: path, line: at.line }, text: at.text, message, ...(suggestion === undefined ? {} : { suggestion }) });
}

const INDENT = "    ";
const ESCAPES: Readonly<Record<string, string>> = { '"': '"', "\\": "\\", n: "\n", t: "\t" };
const ENDS_BARE_RUN = new Set([" ", "\t", '"', "#"]);

export const bareText = (word: Word | undefined): string | undefined =>
  word?.parts.length === 1 && !word.parts[0]!.quoted ? word.parts[0]!.text : undefined;

export const quotedText = (word: Word | undefined): string | undefined =>
  word?.parts.length === 1 && word.parts[0]!.quoted ? word.parts[0]!.text : undefined;

function lex(raw: string, from: number, at: Line, report: Report): { words: Word[]; broken: boolean } {
  const words: Word[] = [];
  let parts: Part[] = [];
  let wordStart = from;
  const endWord = (end: number) => {
    if (parts.length > 0) words.push({ parts, raw: raw.slice(wordStart, end) });
    parts = [];
  };

  let i = from;
  while (i < raw.length) {
    const c = raw.charAt(i);
    if (c === " " || c === "\t") {
      endWord(i);
      i++;
      continue;
    }
    if (parts.length === 0) wordStart = i;
    if (c === "#") {
      report("C0904", at, `Comments can't be written yet (${diagnosticCodes.C0904.issue})`);
      endWord(i);
      return { words, broken: false };
    }
    if (c === '"') {
      let value = "";
      let j = i + 1;
      while (raw.charAt(j) !== '"') {
        if (j >= raw.length) {
          report("C0108", at, "The string isn't closed before the end of the line");
          return { words, broken: true };
        }
        if (raw.charAt(j) === "\\") {
          const escaped = ESCAPES[raw.charAt(j + 1)];
          if (escaped === undefined) {
            report("C0108", at, `\\${raw.charAt(j + 1)} isn't an escape: write \\", \\\\, \\n or \\t`);
            return { words, broken: true };
          }
          value += escaped;
          j += 2;
          continue;
        }
        value += raw.charAt(j);
        j++;
      }
      parts.push({ quoted: true, text: value });
      i = j + 1;
      continue;
    }
    let j = i;
    while (j < raw.length && !ENDS_BARE_RUN.has(raw.charAt(j))) j++;
    parts.push({ quoted: false, text: raw.slice(i, j) });
    i = j;
  }
  endWord(raw.length);
  return { words, broken: false };
}

function kindOf(header: readonly Word[]): FileKind {
  const first = bareText(header[0]);
  return first === "project" || first === "calendar" || first === "code" ? first : "activities";
}

export function readLines(file: SourceFile, report: Report): LexedFile {
  const blocks: Block[] = [];
  let kind: FileKind | undefined;
  let current: Block | undefined;
  let afterBrokenHeader = false;

  file.source.split(/\r?\n/).forEach((raw, index) => {
    if (raw.trim() === "") return;
    const indent = raw.length - raw.trimStart().length;
    const at: Line = { line: index + 1, text: raw.trim(), words: [] };
    if (indent !== 0 && (indent !== INDENT.length || !raw.startsWith(INDENT))) {
      report("C0107", at, `Indent property lines by exactly ${INDENT.length} spaces`);
      return;
    }
    const { words, broken } = lex(raw, indent, at, report);
    if (words.length === 0 && !broken) return;
    const line: Line = { ...at, words };

    if (indent === 0) {
      kind ??= kindOf(words);
      afterBrokenHeader = broken;
      current = broken ? undefined : { header: line, properties: [] };
      if (current) blocks.push(current);
      return;
    }
    kind ??= "activities";
    if (broken) return;
    if (current) current.properties.push(line);
    else if (!afterBrokenHeader) report("C0110", line, "This property line has no header line above it");
  });

  return { path: file.path, kind: kind ?? "activities", blocks };
}

export type RetiredProperty = { code: ErrorCode; message: string; suggestion?: string };

export function propertyLines<const K extends string>(
  lines: readonly Line[],
  allowed: readonly K[],
  report: Report,
  retired: Readonly<Record<string, RetiredProperty>> = {},
): Map<K, Line> {
  const found = new Map<K, Line>();
  for (const line of lines) {
    const keyword = bareText(line.words[0]) ?? line.words[0]?.raw ?? "";
    const known = allowed.find((candidate) => candidate === keyword);
    if (known === undefined) {
      const replaced = Object.hasOwn(retired, keyword) ? retired[keyword] : undefined;
      if (replaced) report(replaced.code, line, replaced.message, replaced.suggestion);
      else report("C0105", line, `Unknown property ${keyword}`, didYouMean(keyword, allowed));
    } else if (found.has(known)) {
      report("C0106", line, `${known} is written twice`);
    } else {
      found.set(known, line);
    }
  }
  return found;
}

export function expectEnd(words: readonly Word[], at: number, fail: Fail, code: ErrorCode): boolean {
  if (at >= words.length) return true;
  fail(code, `Unexpected ${words.slice(at).map((word) => word.raw).join(" ")}`);
  return false;
}
