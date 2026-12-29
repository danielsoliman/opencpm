import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CHANGELOG } from "./bundle.ts";
import { committedReport, compareSurfaces, reportAt, surfaceOf, type ApiPath, type Bump, type Change, type Comparison, type Item } from "./apiSurface.ts";

const REPO = join(import.meta.dirname, "../../..");

export type Version = string & { readonly __brand: "Version" };

const versionOf = (major: number, minor: number, patch: number) => `${major}.${minor}.${patch}` as Version;

export function parseVersion(text: string): Version | undefined {
  const parts = /^(\d+)\.(\d+)\.(\d+)$/.exec(text);
  return parts ? versionOf(Number(parts[1]), Number(parts[2]), Number(parts[3])) : undefined;
}

const partsOf = (version: Version) => {
  const [major = 0, minor = 0, patch = 0] = version.split(".").map(Number);
  return { major, minor, patch };
};

export function compareVersions(a: Version, b: Version): number {
  const x = partsOf(a);
  const y = partsOf(b);
  return x.major - y.major || x.minor - y.minor || x.patch - y.patch;
}

export function lowestAllowed(last: Version, bump: Bump): Version {
  const { major, minor, patch } = partsOf(last);
  if (bump === "breaking") return major === 0 ? versionOf(0, minor + 1, 0) : versionOf(major + 1, 0, 0);
  if (bump === "addition" && major > 0) return versionOf(major, minor + 1, 0);
  return versionOf(major, minor, patch + 1);
}

export type LineContent =
  | { readonly kind: "added" | "removed"; readonly path: string }
  | { readonly kind: "value added" | "value removed"; readonly path: string; readonly value: string }
  | { readonly kind: "renamed"; readonly from: string; readonly to: string }
  | { readonly kind: "retyped"; readonly path: string; readonly from: string; readonly to: string };

export type Line = LineContent & { readonly number: number };

type Api =
  | { readonly kind: "lines"; readonly lines: readonly Line[] }
  | { readonly kind: "no change" }
  | { readonly kind: "first release" }
  | { readonly kind: "nothing" };

export type Release = Version | "Unreleased";

type Notes = { readonly number: number; readonly lines: readonly string[] };

export type Section = { readonly release: Release; readonly number: number; readonly api: Api; readonly notes: Notes | undefined };

const SUBSECTIONS = ["Added", "Changed", "Removed", "Notes"] as const;
const API_SUBSECTIONS = ["Added", "Changed", "Removed"] as const;
type ApiSubsection = (typeof API_SUBSECTIONS)[number];

const SAYS = new Map<string, "no change" | "first release">([
  ["No change to the public API.", "no change"],
  ["First release.", "first release"],
]);

const CODE = "`([^`]+)`";
const ITEM_LINE = new RegExp(`^- ${CODE}$`);
const CODE_HOLDING_BACKTICKS = "``(.*`.*)``";
const VALUE_LINE = new RegExp(`^- ${CODE} value (?:${CODE}|${CODE_HOLDING_BACKTICKS})$`);
const RENAME_LINE = new RegExp(`^- ${CODE} → ${CODE}$`);
const RETYPE_LINE = new RegExp(`^- ${CODE}: ${CODE} → ${CODE}$`);

function readLine(subsection: ApiSubsection, text: string): LineContent | undefined {
  if (subsection === "Changed") {
    const retype = RETYPE_LINE.exec(text);
    if (retype) return { kind: "retyped", path: retype[1]!, from: retype[2]!, to: retype[3]! };
    const rename = RENAME_LINE.exec(text);
    return rename ? { kind: "renamed", from: rename[1]!, to: rename[2]! } : undefined;
  }
  const kind = subsection === "Added" ? "added" : "removed";
  const value = VALUE_LINE.exec(text);
  if (value) return { kind: `value ${kind}`, path: value[1]!, value: (value[2] ?? value[3])! };
  const item = ITEM_LINE.exec(text);
  return item ? { kind, path: item[1]! } : undefined;
}

const tick = (text: string) => (text.includes("`") ? `\`\`${text}\`\`` : `\`${text}\``);

export function formatLine(line: LineContent): string {
  switch (line.kind) {
    case "added":
    case "removed":
      return `- ${tick(line.path)}`;
    case "value added":
    case "value removed":
      return `- ${tick(line.path)} value ${tick(line.value)}`;
    case "renamed":
      return `- ${tick(line.from)} → ${tick(line.to)}`;
    case "retyped":
      return `- ${tick(line.path)}: ${tick(line.from)} → ${tick(line.to)}`;
  }
}

const subsectionOf = (line: LineContent): ApiSubsection =>
  line.kind === "added" || line.kind === "value added" ? "Added" : line.kind === "removed" || line.kind === "value removed" ? "Removed" : "Changed";

export function formatLines(lines: readonly LineContent[]): string {
  return API_SUBSECTIONS.map((subsection) => {
    const formatted = lines.filter((line) => subsectionOf(line) === subsection).map(formatLine);
    return formatted.length > 0 ? `### ${subsection}\n\n${formatted.join("\n")}\n\n` : "";
  }).join("");
}

export function lineFor(change: Change): LineContent {
  switch (change.kind) {
    case "added":
    case "removed":
      return { kind: change.kind, path: change.item };
    case "retyped":
      return { kind: "retyped", path: change.item, from: change.from, to: change.to };
    case "value added":
    case "value removed":
      return { kind: change.kind, path: change.items[0]!, value: change.value };
  }
}

export function parseChangelog(text: string): { readonly sections: readonly Section[]; readonly problems: readonly string[] } {
  const sections: Section[] = [];
  const problems: string[] = [];
  type Open = { release: Release; number: number; lines: Line[]; notes?: { number: number; lines: string[] }; says?: "no change" | "first release"; subsection?: ApiSubsection; bareHeading?: number };
  let open: Open | undefined;

  const reportBareHeading = () => {
    if (open?.bareHeading === undefined) return;
    problems.push(`line ${open.bareHeading}: a ### heading with nothing under it: write a line under it or delete it`);
    open.bareHeading = undefined;
  };

  const close = () => {
    if (open === undefined) return;
    reportBareHeading();
    const { release, number, lines, notes, says } = open;
    const heading = `line ${number}, ## ${release}`;
    if (lines.length > 0 && says !== undefined) problems.push(`${heading}: lists changes, so it can't also say there are none`);
    if (release === "Unreleased" && says !== undefined) problems.push(`${heading}: only a released section says "No change to the public API." or "First release."`);
    if (release !== "Unreleased" && lines.length === 0 && says === undefined) problems.push(`${heading}: lists no change: write "No change to the public API."`);
    const api: Api = lines.length > 0 ? { kind: "lines", lines } : says !== undefined ? { kind: says } : { kind: "nothing" };
    sections.push({ release, number, api, notes });
  };

  text.split("\n").forEach((raw, i) => {
    const number = i + 1;
    const line = raw.trimEnd();
    if (i === 0) {
      if (line !== "# Changelog") problems.push(`line 1: CHANGELOG.md starts with "# Changelog"`);
      return;
    }
    if (line === "") return;

    const heading = /^## (.*)$/.exec(line)?.[1];
    if (heading !== undefined) {
      close();
      const release = heading === "Unreleased" ? heading : parseVersion(heading);
      const previous = sections.at(-1)?.release;
      if (release === undefined) problems.push(`line ${number}: "## ${heading}" is neither Unreleased nor a version`);
      else if (previous === undefined && release !== "Unreleased") problems.push(`line ${number}: the first section is ## Unreleased`);
      else if (previous !== undefined && (release === "Unreleased" || (previous !== "Unreleased" && compareVersions(release, previous) >= 0)))
        problems.push(`line ${number}: ## ${release} is out of order: newest first, below ## Unreleased`);
      open = { release: release ?? "Unreleased", number, lines: [] };
      return;
    }

    const subheading = /^### (.*)$/.exec(line)?.[1];
    if (subheading !== undefined) {
      const subsection = SUBSECTIONS.find((name) => name === subheading);
      if (open === undefined) problems.push(`line ${number}: ### ${subheading} comes before any ## section`);
      else if (subsection === undefined) problems.push(`line ${number}: ### ${subheading} isn't one of ${SUBSECTIONS.map((name) => `### ${name}`).join(", ")}`);
      else if (open.notes !== undefined || (open.subsection !== undefined && SUBSECTIONS.indexOf(subsection) <= SUBSECTIONS.indexOf(open.subsection)))
        problems.push(`line ${number}: ### ${subsection} is out of order: ${SUBSECTIONS.join(", ")}, each at most once`);
      else {
        reportBareHeading();
        open.bareHeading = number;
        if (subsection === "Notes") open.notes = { number, lines: [] };
        else open.subsection = subsection;
      }
      return;
    }

    if (open === undefined) return;
    if (open.subsection !== undefined || open.notes !== undefined) open.bareHeading = undefined;
    if (open.notes !== undefined) {
      open.notes.lines.push(line);
      return;
    }
    if (open.subsection === undefined) {
      const says = SAYS.get(line);
      if (says === undefined || open.says !== undefined) problems.push(`line ${number}: expected "No change to the public API.", "First release." or a ### heading: ${line}`);
      else open.says = says;
      return;
    }
    const content = readLine(open.subsection, line);
    if (content === undefined) problems.push(`line ${number}: matches no line form for ### ${open.subsection}: ${line}`);
    else open.lines.push({ ...content, number });
  });
  close();

  sections.slice(0, -1).forEach((section) => {
    if (section.api.kind === "first release") problems.push(`line ${section.number}: only the oldest section says "First release."`);
  });
  if (sections[0]?.release !== "Unreleased") problems.push("CHANGELOG.md has no ## Unreleased section");
  return { sections, problems };
}

export const NO_RELEASE_TAG = "No release tag found: run git fetch --tags";

export function releaseTags(): Version[] {
  const tags = execFileSync("git", ["tag", "--merged", "HEAD", "--list", "v*"], { cwd: REPO, encoding: "utf8" });
  return tags
    .split("\n")
    .map((tag) => parseVersion(tag.slice(1)))
    .filter((version) => version !== undefined)
    .sort(compareVersions);
}

export function lastRelease(): Version {
  const last = releaseTags().at(-1);
  if (last === undefined) throw new Error(NO_RELEASE_TAG);
  return last;
}

const BUMP_REASON: Record<Exclude<Bump, "none">, string> = { breaking: "something was removed or retyped", addition: "something was added" };

type Surfaces = { readonly old: readonly Item[]; readonly now: readonly Item[] };

function coverage(lines: readonly Line[], changes: readonly Change[], { old, now }: Surfaces) {
  const index = (items: readonly Item[]) => new Map(items.flatMap((item) => item.paths.map((path) => [path, item] as const)));
  const oldAt = index(old);
  const nowAt = index(now);
  const samePlace = (shared: ApiPath, path: string) => [oldAt.get(shared), nowAt.get(shared)].every((item) => item?.paths.some((p) => p === path));
  const reaches = (change: Change, path: string) => (change.kind === "added" || change.kind === "removed") && change.paths.some((p) => p === path);

  const covers = (line: LineContent, change: Change): boolean => {
    switch (line.kind) {
      case "added":
      case "removed":
        return change.kind === line.kind && reaches(change, line.path);
      case "value added":
      case "value removed":
        return change.kind === line.kind && change.value === line.value && change.items.some((name) => samePlace(name, line.path));
      case "retyped":
        return change.kind === "retyped" && change.from === line.from && change.to === line.to && samePlace(change.item, line.path);
      case "renamed":
        return (change.kind === "removed" && reaches(change, line.from)) || (change.kind === "added" && reaches(change, line.to));
    }
  };

  const matches = lines.map((line) => changes.filter((change) => covers(line, change)));
  const coveredBy = changes.map((change) => lines.filter((_, i) => matches[i]!.includes(change)).map((line) => line.number));
  return { matches, coveredBy };
}

type Accounting = Surfaces & {
  readonly section: Section | undefined;
  readonly release: Release;
  readonly since: Version;
  readonly comparison: Comparison;
};

function account({ section, release, since, comparison, ...surfaces }: Accounting): string[] {
  if (section === undefined) return [`CHANGELOG.md has no ## ${release} section`];
  const problems: string[] = [];
  const where = `## ${release}`;
  const lines = section.api.kind === "lines" ? section.api.lines : [];
  const { matches, coveredBy } = coverage(lines, comparison.changes, surfaces);
  lines.forEach((line, i) => {
    const matched = matches[i]!;
    if (line.kind === "renamed") {
      if (!matched.some((change) => change.kind === "removed")) problems.push(`${where}, line ${line.number}: the rename's old path ${tick(line.from)} is not a removed item: ${formatLine(line)}`);
      if (!matched.some((change) => change.kind === "added")) problems.push(`${where}, line ${line.number}: the rename's new path ${tick(line.to)} is not an added item: ${formatLine(line)}`);
    } else if (matched.length === 0) {
      problems.push(`${where}, line ${line.number}: names no change since ${since}: ${formatLine(line)}`);
    }
  });
  comparison.changes.forEach((change, i) => {
    const numbers = coveredBy[i]!;
    const line = lineFor(change);
    if (numbers.length === 0) problems.push(`${where} is missing, under ### ${subsectionOf(line)}: ${formatLine(line)}${release === "Unreleased" ? ": run pnpm changelog" : ""}`);
    if (numbers.length > 1) problems.push(`${where} lists one change more than once, on lines ${numbers.join(", ")}: ${formatLine(line)}`);
  });

  if (release !== "Unreleased" && comparison.bump !== "none") {
    const lowest = lowestAllowed(since, comparison.bump);
    if (compareVersions(release, lowest) < 0) problems.push(`${where}: ${BUMP_REASON[comparison.bump]} since ${since}: this release must be at least ${lowest}`);
  }
  return problems;
}

export type ChangelogCheck = {
  readonly changelog: string;
  readonly version: Version;
  readonly releases: readonly { readonly version: Version; readonly surface: readonly Item[] }[];
  readonly now: readonly Item[];
};

export function checkChangelog({ changelog, version, releases, now }: ChangelogCheck): string[] {
  const parsed = parseChangelog(changelog);
  if (parsed.problems.length > 0) return [...parsed.problems];
  if (releases.length === 0) return [NO_RELEASE_TAG];
  const { sections } = parsed;
  const sorted = [...releases].sort((a, b) => compareVersions(a.version, b.version));
  const last = sorted.at(-1)!;
  const sectionFor = (release: Release) => sections.find((section) => section.release === release);
  const tagged = new Set<Release>(sorted.map((release) => release.version));
  const problems: string[] = [];

  for (const section of sections) {
    if (section.release === "Unreleased" || section.api.kind === "first release" || tagged.has(section.release)) continue;
    if (compareVersions(section.release, version) > 0) problems.push(`## ${section.release} is above VERSION, ${version}`);
    else if (section.release !== version) problems.push(`## ${section.release} has no tag v${section.release} here: run git fetch --tags`);
  }

  sorted.slice(1).forEach((release, i) => {
    const before = sorted[i]!;
    problems.push(
      ...account({ section: sectionFor(release.version), release: release.version, since: before.version, comparison: compareSurfaces(before.surface, release.surface), old: before.surface, now: release.surface }),
    );
  });

  const order = compareVersions(version, last.version);
  const current = { since: last.version, comparison: compareSurfaces(last.surface, now), old: last.surface, now };
  if (order < 0) {
    problems.push(`VERSION ${version} is below the last release, ${last.version}`);
  } else if (order === 0) {
    problems.push(...account({ ...current, section: sectionFor("Unreleased"), release: "Unreleased" }));
  } else {
    problems.push(...account({ ...current, section: sectionFor(version), release: version }));
    const unreleased = sectionFor("Unreleased");
    if (unreleased !== undefined && (unreleased.api.kind !== "nothing" || unreleased.notes !== undefined))
      problems.push(`## Unreleased must be empty: VERSION ${version} is above the last release, ${last.version}, so its lines belong under ## ${version}`);
  }
  return problems;
}

export function fillUnreleased(changelog: string, comparison: Comparison, surfaces: Surfaces): string {
  const { sections, problems } = parseChangelog(changelog);
  if (problems.length > 0) throw new Error(`CHANGELOG.md has to be fixed by hand first:\n${problems.join("\n")}`);
  const [unreleased, next] = sections;
  const existing = unreleased!.api.kind === "lines" ? unreleased!.api.lines : [];
  const { coveredBy } = coverage(existing, comparison.changes, surfaces);
  const missing = comparison.changes.filter((_, i) => coveredBy[i]!.length === 0).map(lineFor);
  if (missing.length === 0) return changelog;
  const text = changelog.split("\n");
  const apiEnd = (unreleased!.notes?.number ?? next?.number ?? text.length + 1) - 1;
  const api = formatLines([...existing, ...missing]).split("\n").slice(0, -1);
  return [...text.slice(0, unreleased!.number), "", ...api, ...text.slice(apiEnd)].join("\n");
}

if (import.meta.main) {
  const since = lastRelease();
  const old = surfaceOf(reportAt(`v${since}`));
  const now = surfaceOf(committedReport());
  const before = readFileSync(CHANGELOG, "utf8");
  const after = fillUnreleased(before, compareSurfaces(old, now), { old, now });
  writeFileSync(CHANGELOG, after);
  execFileSync("pnpm", ["docs:generate"], { cwd: REPO, stdio: "inherit" });
  console.log(after === before ? `CHANGELOG.md already accounts for every change since ${since}.` : `Wrote the changes since ${since} under ## Unreleased in CHANGELOG.md. Fold a removal and an addition into one rename line if that's what happened.`);
}
