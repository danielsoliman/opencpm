import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { parseXml } from "../src/read.ts";
import { anonymize, projectIdentity, selectOriginals } from "./anonymize.ts";

export type Regenerated = { fixture: string; original: string; isNew: boolean; projectId: string; projectNameWords: string[]; bytes: number };

type Folders = { originals: string; fixtures: string; forbidden: readonly string[] };

const FIXTURE_FILE = /^p(\d+)\.xml\.gz$/;

const fixtureName = (number: number) => `p${String(number).padStart(2, "0")}`;

const UNCHANGED_BY_ANONYMIZING = new Set([
  "ObjectId",
  "EarlyStartDate",
  "EarlyFinishDate",
  "LateStartDate",
  "LateFinishDate",
  "RemainingEarlyStartDate",
  "RemainingEarlyFinishDate",
  "RemainingLateStartDate",
  "RemainingLateFinishDate",
]);

function calculatedDates(xml: string): string {
  const activities = parseXml(xml)
    .children.filter((element) => element.name === "Project")
    .flatMap((project) => project.children.filter((element) => element.name === "Activity"));
  return JSON.stringify(
    activities.map((activity) => activity.children.filter(({ name }) => UNCHANGED_BY_ANONYMIZING.has(name)).map(({ name, text }) => [name, text.trim()])),
  );
}

function fixtureNumbers(folder: string): Map<string, number> {
  return new Map(
    readdirSync(folder).flatMap((file): [string, number][] => {
      const number = FIXTURE_FILE.exec(file)?.[1];
      return number === undefined ? [] : [[calculatedDates(gunzipSync(readFileSync(join(folder, file))).toString("utf8")), Number(number)]];
    }),
  );
}

type Numbered = { path: string; xml: string; number: number; isNew: boolean };

function numberOriginals({ originals, fixtures }: Folders): Numbered[] {
  const existing = fixtureNumbers(fixtures);
  const found = selectOriginals(originals).map((path) => {
    const xml = readFileSync(path, "utf8");
    return { path, xml, schedule: calculatedDates(xml) };
  });
  const firstWith = new Map([...found].reverse().map(({ schedule, path }) => [schedule, path]));
  const name = (path: string) => relative(originals, path);
  const problems = [
    ...found.flatMap(({ schedule, path }) => {
      const first = firstWith.get(schedule) ?? path;
      return first === path ? [] : [`${name(first)} and ${name(path)} hold the same schedule. Keep one.`];
    }),
    ...[...existing]
      .filter(([schedule]) => !firstWith.has(schedule))
      .map(([, number]) => `${fixtureName(number)} matches no original. Put its original back, or delete the fixture if it should go.`),
  ];
  if (problems.length > 0) throw new Error(`No fixture was written.\n${problems.join("\n")}`);
  let last = Math.max(0, ...existing.values());
  return found
    .map(({ path, xml, schedule }) => ({ path, xml, number: existing.get(schedule) ?? ++last, isNew: !existing.has(schedule) }))
    .sort((a, b) => a.number - b.number);
}

export function regenerateFixtures(folders: Folders): Regenerated[] {
  return numberOriginals(folders).map(({ path, xml, number, isNew }) => {
    const fixture = fixtureName(number);
    const { projectName, projectId } = projectIdentity(parseXml(xml));
    const result = anonymize(xml, number, folders.forbidden);
    writeFileSync(join(folders.fixtures, `${fixture}.xml.gz`), gzipSync(Buffer.from(result.xml, "utf8"), { level: 9 }));
    writeFileSync(join(folders.fixtures, `${fixture}.not-read.json`), `${JSON.stringify(result.notRead, null, 2)}\n`);
    return {
      fixture,
      original: relative(folders.originals, path),
      isNew,
      projectId,
      projectNameWords: [...new Set(projectName.split(/[^A-Za-z0-9]+/).filter((word) => word.length >= 3))],
      bytes: Buffer.byteLength(result.xml),
    };
  });
}
