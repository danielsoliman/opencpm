import { execFileSync } from "node:child_process";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { compareSurfaces, reportAt, surfaceOf, type Comparison, type Item } from "./apiSurface.ts";
import { CHANGELOG, COMMITTED_REPORT, FRESH_REPORT, SOURCE_MANIFEST } from "./bundle.ts";
import { compareVersions, fillUnreleased, formatLines, lastRelease, lineFor, lowestAllowed, parseChangelog, parseVersion, type Version } from "./changelog.ts";

const REPO = join(import.meta.dirname, "../../..");
export const VERSION_FILE = join(REPO, "packages/lang/src/version.ts");

export type ReleaseFiles = { readonly changelog: string; readonly versionFile: string; readonly manifest: string };

export const LOWEST = "lowest";

export type ReleaseInput = ReleaseFiles & {
  readonly last: Version;
  readonly version: Version | typeof LOWEST;
  readonly comparison: Comparison;
  readonly surfaces: { readonly old: readonly Item[]; readonly now: readonly Item[] };
};

export type ReleasePlan = { readonly kind: "release"; readonly version: Version; readonly files: ReleaseFiles } | { readonly kind: "refused"; readonly reason: string };

const notAbove = (version: Version, last: Version): string | undefined =>
  compareVersions(version, last) > 0 ? undefined : `${version} is not above the last release, ${last}.`;

const VERSION_LINE = /^(export const VERSION: string = ")[^"]*(";)$/m;

function withVersion(versionFile: string, version: Version): string {
  if (!VERSION_LINE.test(versionFile)) throw new Error(`version.ts has no line matching ${VERSION_LINE}`);
  return versionFile.replace(VERSION_LINE, `$1${version}$2`);
}

const manifestSchema = z.record(z.string(), z.unknown()).refine((fields) => typeof fields.version === "string", "package.json has no version");

const manifestWithVersion = (manifest: string, version: Version) => `${JSON.stringify({ ...manifestSchema.parse(JSON.parse(manifest)), version }, null, 2)}\n`;

function moveUnreleased(changelog: string, version: Version): string {
  const [unreleased] = parseChangelog(changelog).sections;
  const says = unreleased!.api.kind === "nothing" ? ["", "No change to the public API."] : [];
  const text = changelog.split("\n");
  text.splice(unreleased!.number - 1, 1, "## Unreleased", "", `## ${version}`, ...says);
  return text.join("\n");
}

export function planRelease({ changelog, versionFile, manifest, last, version: requested, comparison, surfaces }: ReleaseInput): ReleasePlan {
  const lowest = lowestAllowed(last, comparison.bump);
  const version = requested === LOWEST ? lowest : requested;
  const tooLow = notAbove(version, last) ?? (compareVersions(version, lowest) < 0 ? `${version} is too small for what changed since ${last}.` : undefined);
  if (tooLow !== undefined) {
    const changes = formatLines(comparison.changes.map(lineFor));
    return { kind: "refused", reason: `${tooLow} The lowest allowed is ${lowest}.${changes ? `\n\nWhat changed since ${last}:\n\n${changes.trimEnd()}` : ""}` };
  }
  const pending = parseChangelog(changelog).sections.find((section) => section.release !== "Unreleased" && compareVersions(section.release, last) > 0);
  if (pending !== undefined)
    return { kind: "refused", reason: `CHANGELOG.md already has ## ${pending.release}, above the last release, ${last}. If pnpm release stopped partway, run pnpm docs:generate to finish it.` };
  return {
    kind: "release",
    version,
    files: {
      changelog: moveUnreleased(fillUnreleased(changelog, comparison, surfaces), version),
      versionFile: withVersion(versionFile, version),
      manifest: manifestWithVersion(manifest, version),
    },
  };
}

function refuse(reason: string): never {
  console.error(reason);
  process.exit(1);
}

if (import.meta.main) {
  const [requested, ...extra] = process.argv.slice(2);
  const version = extra.length > 0 || requested === undefined ? undefined : requested === LOWEST ? LOWEST : parseVersion(requested);
  if (version === undefined) {
    console.error("usage: pnpm release <major.minor.patch | lowest>");
    process.exit(2);
  }
  const last = lastRelease();
  const notAboveLast = version === LOWEST ? undefined : notAbove(version, last);
  if (notAboveLast !== undefined) refuse(notAboveLast);

  execFileSync(process.execPath, [join(import.meta.dirname, "bundle.ts")], { stdio: "inherit" });
  const old = surfaceOf(reportAt(`v${last}`));
  const now = surfaceOf(readFileSync(FRESH_REPORT, "utf8"));
  const plan = planRelease({
    changelog: readFileSync(CHANGELOG, "utf8"),
    versionFile: readFileSync(VERSION_FILE, "utf8"),
    manifest: readFileSync(SOURCE_MANIFEST, "utf8"),
    last,
    version,
    comparison: compareSurfaces(old, now),
    surfaces: { old, now },
  });
  if (plan.kind === "refused") refuse(plan.reason);

  copyFileSync(FRESH_REPORT, COMMITTED_REPORT);
  writeFileSync(VERSION_FILE, plan.files.versionFile);
  writeFileSync(SOURCE_MANIFEST, plan.files.manifest);
  writeFileSync(CHANGELOG, plan.files.changelog);
  execFileSync("pnpm", ["docs:generate"], { cwd: REPO, stdio: "inherit" });
  console.log(`Prepared ${plan.version}: CHANGELOG.md, VERSION, the manifest, the API report and the docs. Nothing is committed or tagged.

Next:
1. Review ## ${plan.version} in CHANGELOG.md. Fold a removal and an addition into one rename line if that's what happened, and add Notes for behavior.
2. pnpm docs:generate if you edited CHANGELOG.md, then pnpm test, commit and merge.
3. On main: git tag v${plan.version} && git push origin v${plan.version}. The publish workflow does the rest.`);
}
