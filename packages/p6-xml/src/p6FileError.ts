import type { Diagnostic, ErrorCode } from "@opencpm/lang";
import type { Item } from "./items.ts";
import { TOP_OF_THE_FILE, type P6Path } from "./place.ts";

export type Problem = { readonly about: "the file"; readonly message: string } | { readonly about: "an item"; readonly item: Item; readonly place: P6Path; readonly wrong: string };

export const inTheFile = (message: string): Problem => ({ about: "the file", message });

export const problemAt = (item: Item, { place }: { place: P6Path }, wrong: string): Problem => ({ about: "an item", item, place, wrong });

const messageOf = (problem: Problem) => (problem.about === "the file" ? problem.message : `${problem.item}: ${problem.wrong}`);

export function diagnosticOf(code: ErrorCode, problem: Problem): Diagnostic {
  return { code, where: { path: problem.about === "the file" ? TOP_OF_THE_FILE : problem.place }, message: messageOf(problem) };
}

export class P6FileError extends Error {
  readonly problem: Problem;

  constructor(problem: Problem) {
    super(messageOf(problem));
    this.problem = problem;
  }
}
