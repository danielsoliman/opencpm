import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { displayOrder, parseProject, valuesInDisplayOrder, type Schedule, type WbsNode } from "@opencpm/lang";
import type { NotRead } from "../src/fields.ts";
import { importP6Xml, parseXml, type P6Read } from "../src/read.ts";
import { answersFrom, type Answer } from "../testkit/answers.ts";

const dir = fileURLToPath(new URL("../fixtures/", import.meta.url));

export const FIXTURES = readdirSync(dir)
  .filter((name) => name.endsWith(".xml.gz"))
  .map((name) => name.replace(".xml.gz", ""))
  .sort();

function oncePerName<T>(load: (name: string) => T): (name: string) => T {
  const loaded = new Map<string, { value: T }>();
  return (name) => {
    const found = loaded.get(name) ?? { value: load(name) };
    loaded.set(name, found);
    return found.value;
  };
}

export const fixtureXml = oncePerName((name) => gunzipSync(readFileSync(`${dir}${name}.xml.gz`)).toString("utf8"));

export const fixtureRoot = oncePerName((name) => parseXml(fixtureXml(name)));

export const notReadReport = (name: string): NotRead => JSON.parse(readFileSync(`${dir}${name}.not-read.json`, "utf8"));

function readXml(name: string, xml: string): P6Read {
  const { read, diagnostics } = importP6Xml(xml);
  assert.deepEqual(diagnostics, [], name);
  assert.ok(read, name);
  return read;
}

export const readFixture = oncePerName((name) => readXml(name, fixtureXml(name)));

export const CLINIC_FROM_P6 = "clinic-from-p6";

export const clinicFromP6Xml = () => readFileSync(new URL(`./${CLINIC_FROM_P6}.xml`, import.meta.url), "utf8");

export const readClinicFromP6 = (): P6Read => readXml(CLINIC_FROM_P6, clinicFromP6Xml());

export const P6_SCHEDULES: readonly (readonly [string, () => P6Read])[] = [
  ...FIXTURES.map((name) => [name, () => readFixture(name)] as const),
  [CLINIC_FROM_P6, readClinicFromP6],
];

export function loadCpm(files: Readonly<Record<string, string>>): Schedule {
  const { schedule, diagnostics } = parseProject(Object.entries(files).map(([path, source]) => ({ path, source })));
  assert.deepEqual(diagnostics, []);
  assert.ok(schedule);
  return schedule;
}

const repo = fileURLToPath(new URL("../../../", import.meta.url));

function folderSchedule(folder: string): Schedule {
  const paths = readdirSync(folder, { recursive: true, encoding: "utf8" }).filter((path) => path.endsWith(".cpm"));
  return loadCpm(Object.fromEntries(paths.map((path) => [path, readFileSync(`${folder}${path}`, "utf8")])));
}

export const clinicSchedule = (): Schedule => folderSchedule(`${repo}examples/clinic/`);

type AnsweredSchedule = { name: string; schedule: () => Schedule; answersPath: string };

const answeredFolder = (name: string, folder: string): AnsweredSchedule => ({
  name,
  schedule: () => folderSchedule(folder),
  answersPath: `${folder}primavera-cloud.json`,
});

const answeredFixture = (name: string): AnsweredSchedule => ({
  name,
  schedule: () => readFixture(name).schedule,
  answersPath: `${dir}${name}.primavera-cloud.json`,
});

export const ANSWERED_BY_PRIMAVERA_CLOUD: readonly AnsweredSchedule[] = [
  answeredFolder("open-ends-yes", `${dir}open-ends-yes/`),
  answeredFolder("open-ends-no", `${dir}open-ends-no/`),
  answeredFolder("done-out-of-sequence", `${dir}done-out-of-sequence/`),
  answeredFixture("p14"),
  answeredFixture("p15"),
  answeredFixture("p18"),
  answeredFolder("carried-lag", `${dir}carried-lag/`),
  answeredFolder("used-up-lag", `${dir}used-up-lag/`),
  answeredFolder("constraints-retained", `${dir}constraints-retained/`),
  answeredFolder("constraints-override", `${dir}constraints-override/`),
  answeredFolder("expected-retained", `${dir}expected-retained/`),
  answeredFolder("expected-override", `${dir}expected-override/`),
  answeredFolder("loe-override", `${dir}loe-override/`),
  answeredFolder("loe-start-float", `${dir}loe-start-float/`),
  answeredFolder("loe-smallest-float", `${dir}loe-smallest-float/`),
  answeredFolder("loe-work-complete", `${dir}loe-work-complete/`),
  answeredFolder("loe-carried-lag", `${dir}loe-carried-lag/`),
  answeredFolder("medical-office", `${repo}examples/medical-office/`),
];

export const p6ProfessionalSchedule = (): Schedule => folderSchedule(`${dir}loe-professional/`);
export const p6ProfessionalAnswers = (): Answer[] => answersFrom(readFileSync(`${dir}loe-professional/professional.json`, "utf8"));

export function languageSchedule(): Schedule {
  const language = readFileSync(`${repo}LANGUAGE.md`, "utf8");
  const samples = [...language.matchAll(/^```cpm\n([\s\S]*?)^```$/gm)].map((match) => match[1] ?? "");
  return loadCpm(Object.fromEntries(samples.map((sample, i) => [`language-${i + 1}.cpm`, sample])));
}

function numbered<T extends { sortOrder?: number | undefined }>(group: readonly T[], inOrder: (group: readonly T[]) => readonly T[]): Map<T, number> {
  if (group.some((item) => item.sortOrder !== undefined)) return new Map();
  return new Map(inOrder(group).map((item, i) => [item, (i + 1) * 10]));
}

const withNumber = <T extends { sortOrder?: number | undefined }>(item: T, numbers: ReadonlyMap<T, number>): T =>
  numbers.has(item) ? { ...item, sortOrder: numbers.get(item)! } : item;

export function numberedAsP6Would(schedule: Schedule): Schedule {
  const siblings = new Map<string, WbsNode[]>();
  for (const node of schedule.wbs) {
    const parent = JSON.stringify(node.path.slice(0, -1));
    siblings.set(parent, [...(siblings.get(parent) ?? []), node]);
  }
  const numbers = new Map([...siblings.values()].flatMap((group) => [...numbered(group, (nodes) => displayOrder(nodes, (node) => node.path[node.path.length - 1]!))]));
  const codeNumbers = numbered(schedule.codes, (codes) => displayOrder(codes, (code) => code.name));
  const codes = schedule.codes.map((code) => {
    const valueNumbers = numbered(code.values, valuesInDisplayOrder);
    return { ...withNumber(code, codeNumbers), values: code.values.map((value) => withNumber(value, valueNumbers)) };
  });
  return { ...schedule, codes, wbs: schedule.wbs.map((node) => withNumber(node, numbers)) };
}
