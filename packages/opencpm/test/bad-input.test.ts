import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import * as opencpm from "../src/index.ts";

type Bad = { args: unknown[]; message: RegExp };
type Diagnosed = { missing: string; code: string; inputs: { value: unknown; message: RegExp }[] };

const clinic = opencpm.parseProject(opencpm.readProjectFolder(join(import.meta.dirname, "../../../examples/clinic"))).schedule;
assert.ok(clinic);
const withoutDuration = structuredClone(clinic);
const firstActivity = withoutDuration.activities.findIndex((activity) => activity.kind === "activity");
Reflect.deleteProperty(withoutDuration.activities[firstActivity]!, "duration");

const { read: p6Read } = opencpm.importP6Xml(readFileSync(join(import.meta.dirname, "../../p6-xml/test/clinic-from-p6.xml"), "utf8"));
assert.ok(p6Read);
const { schedule: p6Schedule, activities: p6Activities } = p6Read;
const withA1010 = (entry: unknown) => ({ schedule: p6Schedule, activities: new Map<string, unknown>([...p6Activities, ["A1010", entry]]) });

const NOT_VALUES = [undefined, NaN, {}, "x"];

const notASchedule = (name: string): Bad[] => [
  ...NOT_VALUES.map((value) => ({ args: [value], message: new RegExp(`^${name} needs a Schedule: `) })),
  { args: [withoutDuration], message: new RegExp(`^${name} needs a Schedule: activities\\[${firstActivity}\\]\\.duration: `) },
];

const THROWS: Record<string, Bad[]> = {
  formatWorkTime: [
    { args: [undefined, 8], message: /^formatWorkTime needs whole minutes, not undefined$/ },
    { args: [NaN, 8], message: /^formatWorkTime needs whole minutes, not NaN$/ },
    { args: [Infinity, 8], message: /^formatWorkTime needs whole minutes, not Infinity$/ },
    { args: [90.5, 8], message: /^formatWorkTime needs whole minutes, not 90\.5$/ },
    { args: ["x", 8], message: /^formatWorkTime needs whole minutes, not "x"$/ },
    { args: [480, 0], message: /^formatWorkTime needs hours per day above 0, not 0$/ },
    { args: [480, NaN], message: /^formatWorkTime needs hours per day above 0, not NaN$/ },
    { args: [480, undefined], message: /^formatWorkTime needs hours per day above 0, not undefined$/ },
  ],
  summarizeNotRead: [
    ...[undefined, NaN, "x"].map((value) => ({ args: [value], message: /^summarizeNotRead needs the notRead counts importP6Xml returns, not / })),
    { args: [new Map([["Project/Foo", 3]])], message: /^summarizeNotRead needs the notRead counts importP6Xml returns, not an object$/ },
    { args: [{ "Project/Foo": "3" }], message: /^summarizeNotRead needs the notRead counts importP6Xml returns, not "3" for Project\/Foo$/ },
  ],
  calculate: notASchedule("calculate"),
  writeProject: notASchedule("writeProject"),
  exportP6Xml: notASchedule("exportP6Xml"),
  compareWithP6: [
    ...[undefined, NaN, "x"].map((value) => ({ args: [value], message: /^compareWithP6 needs the read importP6Xml returns: it got (undefined|NaN|"x")$/ })),
    { args: [{}], message: /^compareWithP6 needs a Schedule: / },
    { args: [{ schedule: withoutDuration, activities: p6Activities }], message: new RegExp(`^compareWithP6 needs a Schedule: activities\\[${firstActivity}\\]\\.duration: `) },
    { args: [{ schedule: p6Schedule, activities: {} }], message: /: activities is an object, not a Map$/ },
    { args: [{ schedule: p6Schedule, activities: new Map() }], message: /: activities has no entry for A1010$/ },
    { args: [withA1010({ stored: {} })], message: /: A1010 has no list of limitations$/ },
    { args: [withA1010({ limitations: [] })], message: /: A1010 has no stored dates; / },
    { args: [withA1010({ limitations: ["leveled"], stored: {} })], message: /: A1010 has the limitation "leveled", which OpenCPM doesn't know$/ },
    { args: [withA1010({ limitations: [], stored: { start: "2027-01-04T07:00" } })], message: /: A1010 stores start, which isn't an early or late date$/ },
    { args: [withA1010({ limitations: [], stored: { earlyStart: "2027-01-04" } })], message: /: A1010's earlyStart is "2027-01-04", not a date and time / },
    { args: [withA1010({ limitations: [], stored: {}, durations: { remaining: "8" } })], message: /: A1010's remaining is "8", not a number of work minutes$/ },
  ],
  parseProject: [
    ...NOT_VALUES.map((value) => ({ args: [value], message: /^parseProject needs a list of \{ path, source \} files: / })),
    { args: [[{ path: "a.cpm" }]], message: /^parseProject needs a list of \{ path, source \} files: \[0\]\.source: / },
  ],
  importP6Xml: [undefined, NaN, {}].map((value) => ({ args: [value], message: /^importP6Xml needs P6 XML text, not / })),
  readProjectFolder: [
    ...[undefined, NaN, {}].map((value) => ({ args: [value], message: /The "path" argument must be of type string/ })),
    { args: ["x"], message: /^x is not a folder$/ },
  ],
};
const DIAGNOSED: Record<string, Diagnosed> = {
  readSchedule: { missing: "schedule", code: "C0801", inputs: NOT_VALUES.map((value) => ({ value, message: /^Invalid input: expected (object|array), received / })) },
  importP6Xml: {
    missing: "read",
    code: "C0802",
    inputs: [
      { value: "x", message: /^This P6 XML file is incomplete or damaged\. Export it from P6 again\.$/ },
      { value: "<A/><B/>", message: /^This isn't a P6 XML file\. Export the project from P6 as XML\.$/ },
    ],
  },
};

const functions = new Map(Object.entries(opencpm).flatMap(([name, value]) => (typeof value === "function" ? [[name, value as (...args: unknown[]) => unknown] as const] : [])));
const holdsActivities = (arg: unknown) => typeof arg === "object" && arg !== null && "activities" in arg;
const shown = (args: unknown[]) => args.map((arg) => (typeof arg === "number" ? String(arg) : arg === undefined ? "undefined" : arg === withoutDuration ? "<schedule without a duration>" : arg instanceof Map ? "<a Map>" : holdsActivities(arg) ? "<a P6 read with one thing wrong>" : JSON.stringify(arg))).join(", ");
const sorted = (names: Iterable<string>) => [...names].sort();

test("every public function has bad inputs listed here", () => {
  assert.deepEqual(sorted(new Set([...Object.keys(THROWS), ...Object.keys(DIAGNOSED)])), sorted(functions.keys()));
});

for (const [name, cases] of Object.entries(THROWS)) {
  for (const { args, message } of cases) {
    test(`${name}(${shown(args)}) throws ${message}`, () => assert.throws(() => functions.get(name)!(...args), (error) => error instanceof Error && message.test(error.message)));
  }
}

for (const [name, { inputs, missing, code }] of Object.entries(DIAGNOSED)) {
  for (const { value, message } of inputs) {
    test(`${name}(${shown([value])}) returns no ${missing}, only ${code} errors that say ${message}`, () => {
      const result = functions.get(name)!(value) as { [field: string]: unknown; diagnostics: opencpm.Diagnostic[] };
      assert.equal(result[missing], undefined);
      assert.ok(result.diagnostics.length > 0 && result.diagnostics.every((diagnostic) => diagnostic.code === code && message.test(diagnostic.message)));
    });
  }
}

test("formatWorkTime still spells zero as 0d and negative minutes with a leading -", () => {
  assert.deepEqual([0, -480, -570].map((minutes) => opencpm.formatWorkTime(minutes, 8)), ["0d", "-1d", "-1d1h30m"]);
});
