import { z } from "zod";
import type { Comparison, Item } from "./apiSurface.ts";
import { compareVersions, fillUnreleased, formatLines, lineFor, lowestAllowed, parseChangelog, type Version } from "./changelog.ts";

export type ReleaseFiles = { readonly changelog: string; readonly versionFile: string; readonly manifest: string };

export type ReleaseInput = ReleaseFiles & {
  readonly last: Version;
  readonly version: Version;
  readonly comparison: Comparison;
  readonly surfaces: { readonly old: readonly Item[]; readonly now: readonly Item[] };
};

export type ReleasePlan = { readonly kind: "release"; readonly files: ReleaseFiles } | { readonly kind: "refused"; readonly reason: string };

export const notAbove = (version: Version, last: Version): string | undefined =>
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

export function planRelease({ changelog, versionFile, manifest, last, version, comparison, surfaces }: ReleaseInput): ReleasePlan {
  const lowest = lowestAllowed(last, comparison.bump);
  const tooLow = notAbove(version, last) ?? (compareVersions(version, lowest) < 0 ? `${version} is too small for what changed since ${last}.` : undefined);
  if (tooLow !== undefined) {
    const changes = formatLines(comparison.changes.map(lineFor));
    return { kind: "refused", reason: `${tooLow} The lowest allowed is ${lowest}.${changes ? `\n\nWhat changed since ${last}:\n\n${changes.trimEnd()}` : ""}` };
  }
  if (parseChangelog(changelog).sections.some((section) => section.release === version))
    return { kind: "refused", reason: `CHANGELOG.md already has ## ${version}. If pnpm release stopped partway, run pnpm docs:generate to finish it.` };
  return {
    kind: "release",
    files: {
      changelog: moveUnreleased(fillUnreleased(changelog, comparison, surfaces), version),
      versionFile: withVersion(versionFile, version),
      manifest: manifestWithVersion(manifest, version),
    },
  };
}
