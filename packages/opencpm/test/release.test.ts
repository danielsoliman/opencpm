import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { VERSION } from "@opencpm/lang";
import { CHANGELOG, SOURCE_MANIFEST } from "../scripts/bundle.ts";
import { committedReport, compareSurfaces, reportAt, surfaceOf, type Item } from "../scripts/apiSurface.ts";
import { checkChangelog, compareVersions, lowestAllowed, parseChangelog, parseVersion, releaseTags, type Version } from "../scripts/changelog.ts";
import { LOWEST, VERSION_FILE, planRelease, type ReleaseFiles, type ReleasePlan } from "../scripts/release.ts";

const REPO = join(import.meta.dirname, "../../..");

const today: ReleaseFiles = {
  changelog: readFileSync(CHANGELOG, "utf8"),
  versionFile: readFileSync(VERSION_FILE, "utf8"),
  manifest: readFileSync(SOURCE_MANIFEST, "utf8"),
};

const version = parseVersion(VERSION) ?? assert.fail(`VERSION is not a version: ${VERSION}`);
const now = surfaceOf(committedReport());
const tags = releaseTags().map((tag) => ({ version: tag, surface: surfaceOf(reportAt(`v${tag}`)) }));
const newestTag = tags.at(-1) ?? assert.fail("no release tag: run git fetch --tags");
const releases = compareVersions(version, newestTag.version) > 0 ? [...tags, { version, surface: now }] : tags;
const last = releases.at(-1)!;

const plan = (to: Version | typeof LOWEST, surface: readonly Item[] = now, files: ReleaseFiles = today) =>
  planRelease({ ...files, last: last.version, version: to, comparison: compareSurfaces(last.surface, surface), surfaces: { old: last.surface, now: surface } });

const released = (result: ReleasePlan) => (result.kind === "release" ? result.files : assert.fail(`refused: ${result.reason}`));
const refusal = (result: ReleasePlan) => (result.kind === "refused" ? result.reason : assert.fail("released"));

const renamedFloat = surfaceOf(committedReport().replaceAll("totalFloatHours: z.ZodNumber;", "totalFloatWorkHours: z.ZodNumber;"));
const lowest = lowestAllowed(last.version, compareSurfaces(last.surface, now).bump);
const patch = lowestAllowed(last.version, "none");
const minor = lowestAllowed(last.version, "breaking");

describe("planRelease", () => {
  test("at the lowest allowed version, moves Unreleased under its heading, leaves an empty Unreleased above, and sets both version files", () => {
    const [unreleased] = parseChangelog(today.changelog).sections;
    const says = unreleased!.api.kind === "nothing" ? "\n\nNo change to the public API." : "";
    const files = released(plan(lowest));
    assert.equal(files.changelog, today.changelog.replace("## Unreleased\n", `## Unreleased\n\n## ${lowest}${says}\n`));
    assert.deepEqual(checkChangelog({ changelog: files.changelog, version: lowest, releases, now }), []);
    assert.equal(files.versionFile, today.versionFile.replace(`"${VERSION}"`, `"${lowest}"`));
    assert.equal(files.manifest, today.manifest.replace(`"version": "${VERSION}"`, `"version": "${lowest}"`));
  });

  test("with no change and nothing under Unreleased, the release says No change to the public API.", () => {
    const { sections } = parseChangelog(today.changelog);
    const text = today.changelog.split("\n");
    const emptied = [...text.slice(0, sections[0]!.number), "", ...text.slice(sections[1]!.number - 1)].join("\n");
    const files = released(plan(patch, last.surface, { ...today, changelog: emptied }));
    assert.ok(files.changelog.includes(`## Unreleased\n\n## ${patch}\n\nNo change to the public API.\n\n## ${sections[1]!.release}\n`));
    assert.deepEqual(checkChangelog({ changelog: files.changelog, version: patch, releases, now: last.surface }), []);
  });

  test("a version not above the last release refuses, naming the lowest allowed", () => {
    assert.ok(refusal(plan(last.version)).startsWith(`${last.version} is not above the last release, ${last.version}. The lowest allowed is ${lowest}.`));
  });

  test("a breaking change released as a patch refuses, naming the next minor and what changed", () => {
    const reason = refusal(plan(patch, renamedFloat));
    assert.ok(reason.startsWith(`${patch} is too small for what changed since ${last.version}. The lowest allowed is ${minor}.`), reason);
    assert.match(reason, /### Removed\n\n(?:- .*\n)*- `ActivityResult\.totalFloatHours`/);
  });

  test("the same change released as the next minor lists it, and the check passes", () => {
    const files = released(plan(minor, renamedFloat));
    assert.deepEqual(checkChangelog({ changelog: files.changelog, version: minor, releases, now: renamedFloat }), []);
  });

  test("lowest releases the lowest allowed version: the next patch with no change, the next minor with a breaking one", () => {
    assert.deepEqual(plan(LOWEST, last.surface), plan(patch, last.surface));
    assert.deepEqual(plan(LOWEST, renamedFloat), plan(minor, renamedFloat));
  });

  test("releasing again before the tag refuses, at the same version or a higher one: CHANGELOG.md already has the section", () => {
    const once = released(plan(lowest));
    for (const again of [lowest, minor, LOWEST] as const)
      assert.ok(refusal(plan(again, now, once)).startsWith(`CHANGELOG.md already has ## ${lowest}, above the last release, ${last.version}.`));
  });
});

describe("pnpm release", () => {
  const gitStatus = () => execFileSync("git", ["status", "--porcelain"], { cwd: REPO, encoding: "utf8" });
  const scratch = join(REPO, ".scratch/release-test");
  const npmConfig = join(scratch, "npmrc");
  mkdirSync(scratch, { recursive: true });
  writeFileSync(npmConfig, "//registry.npmjs.org/:_authToken=${NODE_AUTH_TOKEN}\n");
  const { NODE_AUTH_TOKEN: _token, ...environment } = process.env;
  const publishEnvironment = { ...environment, NPM_CONFIG_USERCONFIG: npmConfig };
  const command = "packages/opencpm/scripts/release.ts";
  const release = (...args: string[]) => spawnSync(process.execPath, [command, ...args], { cwd: REPO, encoding: "utf8", env: publishEnvironment });

  test("the root script is the command", () => {
    const manifest: { scripts: Record<string, string> } = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8"));
    assert.equal(manifest.scripts.release, `node ${command}`);
  });

  test("the last release refuses before any other work and changes no file", () => {
    const before = gitStatus();
    const { status, stdout, stderr } = release(newestTag.version);
    assert.equal(status, 1, stderr);
    assert.equal(stdout, "");
    assert.ok(stderr.startsWith(`${newestTag.version} is not above the last release, ${newestTag.version}.\n`), stderr);
    assert.equal(gitStatus(), before);
  });

  test("anything but one version prints the usage and exits 2", () => {
    for (const args of [[], ["next"], ["0.9.0", "0.9.1"], ["lowest", "0.9.1"]]) {
      const { status, stderr } = release(...args);
      assert.equal(status, 2, args.join(" "));
      assert.match(stderr, /^usage: pnpm release <major\.minor\.patch \| lowest>\n/);
    }
  });
});
