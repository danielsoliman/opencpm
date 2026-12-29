import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { VERSION } from "@opencpm/lang";
import { CHANGELOG } from "../scripts/bundle.ts";
import { committedReport, compareSurfaces, reportAt, surfaceOf, type Item } from "../scripts/apiSurface.ts";
import {
  NO_RELEASE_TAG,
  checkChangelog,
  compareVersions,
  fillUnreleased,
  formatLine,
  formatLines,
  lineFor,
  lowestAllowed,
  parseChangelog,
  parseVersion,
  releaseTags,
  type LineContent,
  type Version,
} from "../scripts/changelog.ts";
import { reportEdits } from "./helpers/reportEdits.ts";

const changelog = readFileSync(CHANGELOG, "utf8");

const versionOf = (text: string) => parseVersion(text) ?? assert.fail(`not a version: ${text}`);
const version = versionOf(VERSION);
const now = surfaceOf(committedReport());
const tags = releaseTags().map((tag) => ({ version: tag, surface: surfaceOf(reportAt(`v${tag}`)) }));
const newestTag = tags.at(-1);
const releases = newestTag === undefined || compareVersions(version, newestTag.version) > 0 ? [...tags, { version, surface: now }] : tags;
const last = releases.at(-1)!;
const check = (overrides: Partial<Parameters<typeof checkChangelog>[0]>) => checkChangelog({ changelog, version, releases, now, ...overrides });

const { sections } = parseChangelog(changelog);
const unreleasedLines: readonly LineContent[] = sections[0]!.api.kind === "lines" ? sections[0]!.api.lines : [];
const textLines = changelog.split("\n");
const intro = textLines.slice(0, sections[0]!.number - 1).join("\n");
const released = textLines.slice(sections[1]!.number - 1).join("\n");

const changelogWith = (unreleased: string, release?: { readonly version: Version; readonly body: string }) =>
  `${intro}\n## Unreleased\n\n${unreleased}${release ? `## ${release.version}\n\n${release.body}` : ""}${released}`;

const renamedFloat = committedReport().replaceAll("totalFloatHours: z.ZodNumber;", "totalFloatWorkHours: z.ZodNumber;");

const linesSinceLastRelease = (report: string) => compareSurfaces(last.surface, surfaceOf(report)).changes.map(lineFor);

describe("CHANGELOG.md", () => {
  test("has Unreleased, then every release newest first, back to 0.1.0", () => {
    assert.deepEqual(parseChangelog(changelog).problems, []);
    const releasesListed = sections.map((section) => section.release);
    assert.equal(releasesListed[0], "Unreleased");
    assert.deepEqual(releasesListed.slice(-6), ["0.3.0", "0.2.1", "0.2.0", "0.1.2", "0.1.1", "0.1.0"]);
  });

  test("0.2.0 and 0.3.0 name their renames, and 0.1.0 is the first release", () => {
    const linesOf = (release: string) => {
      const api = sections.find((section) => section.release === release)?.api;
      return api?.kind === "lines" ? api.lines.map(formatLine) : api?.kind;
    };
    assert.deepEqual(linesOf("0.2.0"), ["- `ActivityResult.totalFloatMinutes` → `ActivityResult.totalFloatHours`", "- `ActivityResult.freeFloatMinutes` → `ActivityResult.freeFloatHours`"]);
    assert.deepEqual(linesOf("0.3.0"), ["- `compile` → `calculate`", "- `Compiled` → `Calculated`"]);
    assert.equal(linesOf("0.1.0"), "first release");
  });

  test("a line that matches no line form fails, naming its line number", () => {
    const broken = changelogWith("### Added\n\n- totalFloatHours\n\n");
    const number = broken.split("\n").indexOf("- totalFloatHours") + 1;
    assert.deepEqual(checkChangelog({ changelog: broken, version, releases, now }), [`line ${number}: matches no line form for ### Added: - totalFloatHours`]);
  });

  test("a value that holds backticks is written in double ones and read back whole, and in single ones it matches no line form", () => {
    const holdsBackticks: LineContent = { kind: "value added", path: "diagnosticCodes.C0999.whatYouSee", value: '"No dates (`not-calculated`)."' };
    const line = formatLine(holdsBackticks);
    assert.equal(line, '- `diagnosticCodes.C0999.whatYouSee` value ``"No dates (`not-calculated`)."``');
    const { sections, problems } = parseChangelog(changelogWith(`### Added\n\n${line}\n\n`));
    assert.deepEqual(problems, []);
    const { api } = sections[0]!;
    assert.deepEqual(api.kind === "lines" ? api.lines.map(({ number: _number, ...content }) => content) : api.kind, [holdsBackticks]);
    assert.equal(parseChangelog(changelogWith(`### Added\n\n${line.replaceAll("``", "`")}\n\n`)).problems.length, 1);
  });

  test("a ### heading with nothing under it fails, as when a release leaves one behind under Unreleased", () => {
    const leftover = changelogWith("### Added\n\n");
    const number = leftover.split("\n").indexOf("### Added") + 1;
    assert.deepEqual(parseChangelog(leftover).problems, [`line ${number}: a ### heading with nothing under it: write a line under it or delete it`]);
  });

  test("a released section that lists nothing must say so", () => {
    const silent = changelog.replace("## 0.1.2\n\nNo change to the public API.\n", "## 0.1.2\n");
    assert.match(parseChangelog(silent).problems.join("\n"), /## 0\.1\.2: lists no change: write "No change to the public API\."/);
  });
});

describe("the changelog accounts for every change in the public API", () => {
  test("today's CHANGELOG.md, VERSION and release tags pass", () => {
    assert.deepEqual(check({ releases: tags }), []);
  });

  test("with no release tag reachable, it says to fetch the tags", () => {
    assert.deepEqual(check({ releases: [] }), [NO_RELEASE_TAG]);
  });

  test("a released section whose tag isn't here fails, naming the tag", () => {
    const withoutTag = releases.filter((release) => release.version !== "0.2.0");
    assert.ok(check({ releases: withoutTag }).includes("## 0.2.0 has no tag v0.2.0 here: run git fetch --tags"));
  });

  const valueLine: LineContent = { kind: "value added", path: "Diagnostic.code", value: '"C0999"' };
  const withNewCode = surfaceOf(reportEdits.M4(committedReport()));

  test("a new code with its value line passes, and the same line with no such change is stale", () => {
    const withLine = changelogWith(formatLines([...unreleasedLines, valueLine]));
    assert.deepEqual(check({ changelog: withLine, now: withNewCode }), []);
    const number = withLine.split("\n").indexOf(formatLine(valueLine)) + 1;
    assert.deepEqual(check({ changelog: withLine }), [`## Unreleased, line ${number}: names no change since ${last.version}: - \`Diagnostic.code\` value \`"C0999"\``]);
  });

  test("a retype is named by a path that changed: dataDate gaining a default retypes ScheduleInput's, not Schedule's", () => {
    const withDefault = surfaceOf(reportEdits.M19(committedReport()));
    const retype = (path: string) => changelogWith(formatLines([...unreleasedLines, { kind: "retyped", path, from: "string", to: "string | undefined" }]));
    assert.deepEqual(check({ changelog: retype("ScheduleInput.project.dataDate"), now: withDefault }), []);
    assert.ok(check({ changelog: retype("Schedule.project.dataDate"), now: withDefault }).some((problem) => problem.includes("names no change since")));
  });

  test("a change listed twice fails", () => {
    const twice = changelogWith(formatLines([...unreleasedLines, valueLine, valueLine]));
    assert.match(check({ changelog: twice, now: withNewCode }).join("\n"), /## Unreleased lists one change more than once, on lines \d+, \d+: - `Diagnostic.code` value `"C0999"`/);
  });

  test("a rename whose old path wasn't removed, or whose new path wasn't added, fails", () => {
    const renamed = surfaceOf(renamedFloat);
    const rename = (from: string, to: string) => changelogWith(formatLines([...unreleasedLines, { kind: "renamed", from, to }]));
    assert.deepEqual(check({ changelog: rename("ActivityResult.totalFloatHours", "ActivityResult.totalFloatWorkHours"), now: renamed }), []);
    const wrongOld = check({ changelog: rename("ActivityResult.freeFloatHours", "ActivityResult.totalFloatWorkHours"), now: renamed });
    assert.ok(wrongOld.some((problem) => problem.includes("the rename's old path `ActivityResult.freeFloatHours` is not a removed item")));
    const wrongNew = check({ changelog: rename("ActivityResult.totalFloatHours", "ActivityResult.floatHours"), now: renamed });
    assert.ok(wrongNew.some((problem) => problem.includes("the rename's new path `ActivityResult.floatHours` is not an added item")));
  });

  test("history: a release section that drops its lines fails", () => {
    const dropped = changelog.replace(/## 0\.2\.0\n\n### Changed\n\n[^#]*/, "## 0.2.0\n\nNo change to the public API.\n\n");
    const problems = check({ changelog: dropped });
    assert.ok(problems.includes("## 0.2.0 is missing, under ### Removed: - `ActivityResult.totalFloatMinutes`"));
    assert.ok(problems.includes("## 0.2.0 is missing, under ### Added: - `ActivityResult.totalFloatHours`"));
  });
});

describe("the version", () => {
  const breaking = reportEdits.M5(committedReport());
  const breakingLines = linesSinceLastRelease(breaking);
  const release = (to: Version, unreleased = "") => changelogWith(unreleased, { version: to, body: formatLines(breakingLines) || "No change to the public API.\n\n" });
  const patch = lowestAllowed(last.version, "none");
  const minor = lowestAllowed(last.version, "breaking");

  test("a removal released as a patch fails, naming the lowest allowed version", () => {
    assert.deepEqual(check({ changelog: release(patch), version: patch, now: surfaceOf(breaking) }), [
      `## ${patch}: something was removed or retyped since ${last.version}: this release must be at least ${minor}`,
    ]);
  });

  test("the same removal released with the middle number up passes", () => {
    assert.deepEqual(check({ changelog: release(minor), version: minor, now: surfaceOf(breaking) }), []);
  });

  test("above the last release, Unreleased must be empty", () => {
    assert.deepEqual(check({ changelog: release(minor, "### Notes\n\n- left behind\n\n"), version: minor, now: surfaceOf(breaking) }), [
      `## Unreleased must be empty: VERSION ${minor} is above the last release, ${last.version}, so its lines belong under ## ${minor}`,
    ]);
  });

  test("below the last release fails", () => {
    assert.ok(check({ version: versionOf("0.0.1") }).includes(`VERSION 0.0.1 is below the last release, ${last.version}`));
  });

  test("the lowest allowed version: on 0.x a break moves the middle number; from 1.0 the first, and an addition the middle", () => {
    const lowest = (from: string, bump: "breaking" | "addition" | "none") => lowestAllowed(versionOf(from), bump);
    assert.deepEqual([lowest("0.2.1", "breaking"), lowest("0.2.1", "addition"), lowest("0.2.1", "none")], ["0.3.0", "0.2.2", "0.2.2"]);
    assert.deepEqual([lowest("1.2.3", "breaking"), lowest("1.2.3", "addition"), lowest("1.2.3", "none")], ["2.0.0", "1.3.0", "1.2.4"]);
  });
});

describe("release day", () => {
  const next = lowestAllowed(last.version, compareSurfaces(last.surface, now).bump);
  const releaseSection = { version: next, body: formatLines(unreleasedLines) || "No change to the public API.\n\n" };

  test("the release PR passes: VERSION above the last tag, Unreleased moved under its version", () => {
    assert.deepEqual(check({ changelog: changelogWith("", releaseSection), version: next }), []);
  });

  test("the tag commit passes: the new tag is the last release, and history checks its section", () => {
    const tagged: { version: Version; surface: readonly Item[] }[] = [...releases, { version: next, surface: now }];
    assert.deepEqual(check({ changelog: changelogWith("", releaseSection), version: next, releases: tagged }), []);
  });
});

describe("pnpm changelog", () => {
  const renamed = surfaceOf(renamedFloat);
  const sinceLast = (surface: readonly Item[]) => ({ comparison: compareSurfaces(last.surface, surface), surfaces: { old: last.surface, now: surface } });

  test("a renamed field with no line fails, naming the field and pnpm changelog", () => {
    const problems = check({ now: renamed });
    assert.ok(problems.includes("## Unreleased is missing, under ### Removed: - `ActivityResult.totalFloatHours`: run pnpm changelog"), problems.join("\n"));
    assert.ok(problems.includes("## Unreleased is missing, under ### Added: - `ActivityResult.totalFloatWorkHours`: run pnpm changelog"), problems.join("\n"));
  });

  test("writes the missing lines into Unreleased, after which the check passes, and a second run changes nothing", () => {
    const { comparison, surfaces } = sinceLast(renamed);
    const filled = fillUnreleased(changelog, comparison, surfaces);
    assert.deepEqual(checkChangelog({ changelog: filled, version, releases, now: renamed }), []);
    assert.equal(fillUnreleased(filled, comparison, surfaces), filled);
  });

  test("keeps the lines already there and Unreleased's notes as written", () => {
    const withNotes = changelogWith(`${formatLines(unreleasedLines)}### Notes\n\n- Kept as written.\n\n`);
    const { comparison, surfaces } = sinceLast(renamed);
    const filled = fillUnreleased(withNotes, comparison, surfaces);
    assert.ok(filled.includes("### Notes\n\n- Kept as written.\n\n## "));
    for (const line of unreleasedLines) assert.ok(filled.includes(`${formatLine(line)}\n`));
    assert.deepEqual(checkChangelog({ changelog: filled, version, releases, now: renamed }), []);
  });

  test("with every change already listed, changes nothing", () => {
    const { comparison, surfaces } = sinceLast(now);
    assert.equal(fillUnreleased(changelog, comparison, surfaces), changelog);
  });
});
