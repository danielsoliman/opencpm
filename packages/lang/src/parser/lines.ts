import type { ErrorCode } from "../schema/codes.ts";
import type { ErrorDiagnostic } from "../schema/diagnostic.ts";

export type SourceFile = { path: string; source: string };

export type Part = { quoted: boolean; text: string };
export type Word = { parts: readonly Part[]; raw: string };
export type Line = { line: number; text: string; words: readonly Word[] };
export type Block = { header: Line; properties: Line[] };
export type FileKind = "project" | "calendar" | "activities";
export type LexedFile = { path: string; kind: FileKind; blocks: Block[] };

export type Report = (code: ErrorCode, at: Line, message: string, suggestion?: string) => void;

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
      report("B0904", at, "Comments can't be written yet (BAT-31)");
      endWord(i);
      return { words, broken: false };
    }
    if (c === '"') {
      let value = "";
      let j = i + 1;
      while (raw.charAt(j) !== '"') {
        if (j >= raw.length) {
          report("B0108", at, "The string isn't closed before the end of the line");
          return { words, broken: true };
        }
        if (raw.charAt(j) === "\\") {
          const escaped = ESCAPES[raw.charAt(j + 1)];
          if (escaped === undefined) {
            report("B0108", at, `\\${raw.charAt(j + 1)} isn't an escape: write \\", \\\\, \\n or \\t`);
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
  return first === "project" || first === "calendar" ? first : "activities";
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
      report("B0107", at, `Indent property lines by exactly ${INDENT.length} spaces`);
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
    else if (!afterBrokenHeader) report("B0110", line, "This property line has no header line above it");
  });

  return { path: file.path, kind: kind ?? "activities", blocks };
}
