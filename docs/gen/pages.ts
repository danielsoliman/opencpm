import { readFileSync } from "node:fs";
import { join } from "node:path";
import { diagnosticCodes } from "@opencpm/lang";
import { committedReports, limitationsMarkdown } from "@opencpm/p6-xml/limitations";
import { copied, frontMatter, own, splitFirstHeading, titledByFirstHeading, type Part } from "./parts.ts";

export const REPO = join(import.meta.dirname, "../..");
export const LANGUAGE_FILE = join(REPO, "LANGUAGE.md");
export const GUIDE_FILE = join(REPO, "packages/opencpm/README.md");
export const CHANGELOG_FILE = join(REPO, "CHANGELOG.md");
export const MARK_FILE = join(REPO, "brand/mark.svg");
export const DOCS_JSON = join(REPO, "docs/docs.json");

const read = (file: string) => readFileSync(file, "utf8");

export const languagePage = (): Part[] => titledByFirstHeading(read(LANGUAGE_FILE));

export const changelogPage = (): Part[] => titledByFirstHeading(read(CHANGELOG_FILE));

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

function pagesOf(item: unknown): string[] {
  if (typeof item === "string") return [item];
  if (typeof item === "object" && item !== null) {
    const children = "pages" in item ? item.pages : "groups" in item ? item.groups : undefined;
    if (Array.isArray(children)) return children.flatMap(pagesOf);
  }
  throw new Error(`docs.json: not a page or a group: ${JSON.stringify(item)}`);
}

export function navigationPages(): string[] {
  const settings: unknown = JSON.parse(read(DOCS_JSON));
  if (typeof settings !== "object" || settings === null || !("navigation" in settings)) throw new Error("docs.json has no navigation");
  return pagesOf(settings.navigation);
}

export function llmsText(): Part[] {
  const language = read(LANGUAGE_FILE);
  const firstParagraph = splitFirstHeading(language).rest.trim().split("\n\n")[0] ?? "";
  return [
    own("# OpenCPM\n\n> "),
    copied(firstParagraph),
    own("\n\n## Pages\n\nEvery page of this site, as Markdown:\n\n"),
    ...navigationPages().map((path) => copied(`- [${path}](/${path}.md)\n`)),
    own("\n## The language\n\nThe whole of the language reference, so this file alone is enough to write `.cpm`:\n\n"),
    copied(language),
  ];
}

export const logo = (): Part[] => [copied(read(MARK_FILE))];
