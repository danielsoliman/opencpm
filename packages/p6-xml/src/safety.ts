import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { elementPaths, isKept } from "./fields.ts";
import { parseXml } from "./read.ts";

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();

export function mainCheckoutScratch(): string {
  return join(dirname(git("rev-parse", "--path-format=absolute", "--git-common-dir")), ".scratch", "lang-v0");
}

export const forbiddenListPath = () => join(mainCheckoutScratch(), "forbidden-words.txt");

export function ownerNames(): string[] {
  const rootCommit = git("rev-list", "--max-parents=0", "HEAD");
  return git("show", "-s", "--format=%an", rootCommit)
    .split(/\s+/)
    .filter((word) => word.length > 2);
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

export function checkFixture(xml: string, forbidden: readonly string[], owner: readonly string[]): SafetyProblem[] {
  return [
    ...wordProblems(xml, forbidden, owner),
    ...[...elementPaths(parseXml(xml))].filter((path) => !isKept(path)).map((path) => ({ kind: "element-not-read" as const, path })),
  ];
}
