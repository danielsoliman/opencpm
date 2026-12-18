import { readFileSync } from "node:fs";
import { join } from "node:path";
import { diagnosticCodes } from "@opencpm/lang";
import { committedReports, limitationsMarkdown } from "@opencpm/p6-xml/limitations";
import { copied, frontMatter, joinParts, own, readFrontMatter, splitFirstHeading, titledByFirstHeading, type Part } from "./parts.ts";

export const REPO = join(import.meta.dirname, "../..");
export const LANGUAGE_FILE = join(REPO, "LANGUAGE.md");
export const GUIDE_FILE = join(REPO, "packages/opencpm/README.md");
export const CHANGELOG_FILE = join(REPO, "CHANGELOG.md");
export const MARK_FILE = join(REPO, "brand/mark.svg");
export const DOCS = join(REPO, "docs");
export const DOCS_JSON = join(DOCS, "docs.json");
export const PACKAGE_MANIFEST = join(REPO, "packages/opencpm/package.json");

const read = (file: string) => readFileSync(file, "utf8");

export function published(): { readonly description: string; readonly homepage: string } {
  const manifest: unknown = JSON.parse(read(PACKAGE_MANIFEST));
  if (typeof manifest !== "object" || manifest === null) throw new Error("packages/opencpm/package.json is not an object");
  if (!("description" in manifest) || typeof manifest.description !== "string") throw new Error("packages/opencpm/package.json has no description");
  if (!("homepage" in manifest) || typeof manifest.homepage !== "string") throw new Error("packages/opencpm/package.json has no homepage");
  return { description: manifest.description, homepage: manifest.homepage };
}

export const languagePage = (): Part[] =>
  titledByFirstHeading(read(LANGUAGE_FILE), "The language reference for .cpm files: the project, calendars, WBS, activities, relationships, constraints and progress.");

export const changelogPage = (): Part[] => titledByFirstHeading(read(CHANGELOG_FILE), "What changed in OpenCPM's public API, release by release.");

export function libraryPage(): Part[] {
  const { rest } = splitFirstHeading(read(GUIDE_FILE));
  return [
    ...frontMatter(
      own("Using OpenCPM in code"),
      own("Install the opencpm package and call it from JavaScript or TypeScript: read a schedule, calculate it, and import and export P6 XML."),
    ),
    copied(rest.replaceAll(/^```ts run$/gm, "```ts")),
  ];
}

export function diagnosticsPage(): Part[] {
  const rows = Object.entries(diagnosticCodes).flatMap(([code, entry]): Part[] => {
    const kind = "severity" in entry ? entry.severity : "error";
    const shownCode = code.startsWith("C09") ? `[${code}](/limitations)` : code;
    return [own("| "), copied(shownCode), own(` | ${kind} | `), copied(entry.summary), own(" |\n")];
  });
  return [
    ...frontMatter(own("Diagnostics"), own("Every code OpenCPM reports about a schedule: the errors, warnings and limitations, and what each one means.")),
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

export const limitationsPage = (): Part[] =>
  titledByFirstHeading(limitationsMarkdown(committedReports()), "What OpenCPM doesn't calculate yet, what the P6 XML import leaves out, and what you see meanwhile.");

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

export function llmsText(generatedPages: Readonly<Record<string, readonly Part[]>>): Part[] {
  const { description, homepage } = published();
  const pageText = (path: string) => {
    const generated = generatedPages[`${path}.md`] ?? generatedPages[`${path}.mdx`];
    return generated ? joinParts(generated) : read(join(DOCS, `${path}.mdx`));
  };
  return [
    own("# OpenCPM\n\n> "),
    copied(description),
    own("\n\n## Pages\n\nEvery page of this site, as Markdown:\n\n"),
    ...navigationPages().map((path) => {
      const page = readFrontMatter(pageText(path));
      return copied(`- [${page.title}](${homepage}/${path}.md): ${page.description}\n`);
    }),
    own("\n## The language\n\nThe whole of the language reference, so this file alone is enough to write `.cpm`:\n\n"),
    copied(read(LANGUAGE_FILE)),
  ];
}

export const logo = (): Part[] => [copied(read(MARK_FILE))];
