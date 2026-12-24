import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { gunzipSync } from "node:zlib";
import { forbiddenWords } from "./anonymize.ts";
import { elementPaths, isKept } from "../src/fields.ts";
import { parseXml } from "../src/read.ts";

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();

export function mainCheckoutScratch(): string {
  return join(dirname(git("rev-parse", "--path-format=absolute", "--git-common-dir")), ".scratch", "lang-v0");
}

export type ForbiddenList = { kind: "found"; words: string[] } | { kind: "absent"; reason: string };

export function readForbiddenList(): ForbiddenList {
  const fromEnv = process.env.OPENCPM_FORBIDDEN_WORDS;
  const path = fromEnv || join(mainCheckoutScratch(), "forbidden-words.txt");
  if (!existsSync(path)) {
    if (fromEnv) throw new Error(`OPENCPM_FORBIDDEN_WORDS points at ${path}, which doesn't exist`);
    return { kind: "absent", reason: `no forbidden-words list at ${path}; set OPENCPM_FORBIDDEN_WORDS to its path` };
  }
  const words = forbiddenWords(readFileSync(path, "utf8"));
  if (words.length === 0) throw new Error(`The forbidden-words list at ${path} holds no words`);
  return { kind: "found", words };
}

export function ownerNames(): string[] {
  const rootCommit = git("rev-list", "--max-parents=0", "HEAD");
  return git("show", "-s", "--format=%an", rootCommit)
    .split(/\s+/)
    .filter((word) => word.length > 2);
}

const LOCKFILE = "pnpm-lock.yaml";
const CHECKSUM = /integrity: [^,}\s]+/g;

export function repoFileText(path: string, bytes: Uint8Array): string {
  if (path.endsWith(".gz")) return gunzipSync(bytes).toString("utf8");
  const text = Buffer.from(bytes).toString("utf8");
  return path === LOCKFILE ? text.replaceAll(CHECKSUM, "integrity: ") : text;
}

export type SafetyProblem =
  | { kind: "forbidden-word"; word: string; at: number }
  | { kind: "owner-name"; at: number }
  | { kind: "element-not-read"; path: string };

function hits(text: string, word: string): number[] {
  const lower = text.toLowerCase();
  const needle = word.toLowerCase();
  const found: number[] = [];
  for (let at = lower.indexOf(needle); needle !== "" && at !== -1; at = lower.indexOf(needle, at + 1)) found.push(at);
  return found;
}

export function wordProblems(text: string, forbidden: readonly string[], owner: readonly string[]): SafetyProblem[] {
  return [
    ...forbidden.flatMap((word) => hits(text, word).map((at) => ({ kind: "forbidden-word" as const, word, at }))),
    ...owner.flatMap((word) => hits(text, word).map((at) => ({ kind: "owner-name" as const, at }))),
  ];
}

export function scanForForbiddenWords(xml: string, forbidden: readonly string[], owner: readonly string[]): SafetyProblem[] {
  return [
    ...wordProblems(xml, forbidden, owner),
    ...[...elementPaths(parseXml(xml))].filter((path) => !isKept(path)).map((path) => ({ kind: "element-not-read" as const, path })),
  ];
}

export function describeProblem(problem: SafetyProblem, forbidden: readonly string[]): string {
  if (problem.kind === "forbidden-word") return `list entry ${forbidden.indexOf(problem.word) + 1} at character ${problem.at}`;
  if (problem.kind === "owner-name") return `owner's name at character ${problem.at}`;
  return `element not read: ${problem.path}`;
}
