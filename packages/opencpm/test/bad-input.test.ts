import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import * as opencpm from "../src/index.ts";

type Bad = { args: unknown[]; message: RegExp };

const clinic = opencpm.parseProject(opencpm.readProjectFolder(join(import.meta.dirname, "../../../examples/clinic"))).schedule;
assert.ok(clinic);
const withoutDuration = structuredClone(clinic);
const firstActivity = withoutDuration.activities.findIndex((activity) => activity.kind === "activity");
Reflect.deleteProperty(withoutDuration.activities[firstActivity]!, "duration");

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
  parseProject: [
    ...NOT_VALUES.map((value) => ({ args: [value], message: /^parseProject needs a list of \{ path, source \} files: / })),
    { args: [[{ path: "a.cpm" }]], message: /^parseProject needs a list of \{ path, source \} files: \[0\]\.source: / },
  ],
  importP6Xml: [
    ...[undefined, NaN, {}].map((value) => ({ args: [value], message: /^importP6Xml needs P6 XML text, not / })),
    { args: ["x"], message: /^This P6 XML file is incomplete or damaged\. Export it from P6 again\.$/ },
    { args: ["<A/><B/>"], message: /^Expected one root element, found 2$/ },
  ],
  readProjectFolder: [
    ...[undefined, NaN, {}].map((value) => ({ args: [value], message: /The "path" argument must be of type string/ })),
    { args: ["x"], message: /^x is not a folder$/ },
  ],
};
const DIAGNOSED: Record<string, unknown[][]> = { readSchedule: NOT_VALUES.map((value) => [value]) };

const functions = new Map(Object.entries(opencpm).flatMap(([name, value]) => (typeof value === "function" ? [[name, value as (...args: unknown[]) => unknown] as const] : [])));
const shown = (args: unknown[]) => args.map((arg) => (typeof arg === "number" ? String(arg) : arg === undefined ? "undefined" : arg === withoutDuration ? "<schedule without a duration>" : arg instanceof Map ? "<a Map>" : JSON.stringify(arg))).join(", ");
const sorted = (names: Iterable<string>) => [...names].sort();

test("every public function has bad inputs listed here", () => {
  assert.deepEqual(sorted([...Object.keys(THROWS), ...Object.keys(DIAGNOSED)]), sorted(functions.keys()));
});

for (const [name, cases] of Object.entries(THROWS)) {
  for (const { args, message } of cases) {
    test(`${name}(${shown(args)}) throws ${message}`, () => assert.throws(() => functions.get(name)!(...args), (error) => error instanceof Error && message.test(error.message)));
  }
}

for (const [value] of DIAGNOSED.readSchedule!) {
  test(`readSchedule(${shown([value])}) returns no schedule, only C0801 errors`, () => {
    const { schedule, diagnostics } = opencpm.readSchedule(value);
    assert.equal(schedule, undefined);
    assert.ok(diagnostics.length > 0 && diagnostics.every((diagnostic) => diagnostic.code === "C0801"));
  });
}

test("formatWorkTime still spells zero as 0d and negative minutes with a leading -", () => {
  assert.deepEqual([0, -480, -570].map((minutes) => opencpm.formatWorkTime(minutes, 8)), ["0d", "-1d", "-1d1h30m"]);
});
