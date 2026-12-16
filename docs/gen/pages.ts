import { readFileSync } from "node:fs";
import { join } from "node:path";
import { diagnosticCodes } from "@opencpm/lang";
import { committedReports, limitationsMarkdown } from "@opencpm/p6-xml/limitations";
import { copied, frontMatter, own, splitFirstHeading, titledByFirstHeading, type Part } from "./parts.ts";

export const REPO = join(import.meta.dirname, "../..");
export const LANGUAGE_FILE = join(REPO, "LANGUAGE.md");
export const GUIDE_FILE = join(REPO, "packages/opencpm/README.md");
export const MARK_FILE = join(REPO, "brand/mark.svg");

const read = (file: string) => readFileSync(file, "utf8");

export const languagePage = (): Part[] => titledByFirstHeading(read(LANGUAGE_FILE));

export function libraryPage(): Part[] {
  const { rest } = splitFirstHeading(read(GUIDE_FILE));
  return [...frontMatter(own("Using OpenCPM in code")), copied(rest.replaceAll(/^```ts run$/gm, "```ts"))];
}

export function diagnosticsPage(): Part[] {
  const rows = Object.entries(diagnosticCodes).flatMap(([code, entry]): Part[] => {
    const kind = "severity" in entry ? entry.severity : "error";
    const shownCode = code.startsWith("C09") ? `[${code}](/limitations)` : code;
    return [own("| "), copied(shownCode), own(` | ${kind} | `), copied(entry.summary), own(" |\n")];
  });
  return [
    ...frontMatter(own("Diagnostics")),
    own(`
Every message OpenCPM gives about a schedule carries one of these codes.

- An **error** stops the schedule, as a logic loop stops F9 in P6: nothing is calculated until it's fixed.
- A **warning**, such as an activity with no predecessors, is reported, and the schedule still calculates.
- A **limitation** is reported, and the schedule loads, but part of the calculation is left out until OpenCPM supports it.

Codes C0901 to C0916 are things OpenCPM doesn't do yet, some errors and some limitations. Each links to [Limitations](/limitations), which says what you see meanwhile.

| Code | Kind | What it means |
| -- | -- | -- |
`),
    ...rows,
  ];
}

export const limitationsPage = (): Part[] => titledByFirstHeading(limitationsMarkdown(committedReports()));

export const logo = (): Part[] => [copied(read(MARK_FILE))];
