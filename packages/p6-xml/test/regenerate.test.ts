import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { regenerateFixtures } from "../testkit/regenerate.ts";

const scratch = fileURLToPath(new URL("../../../.scratch/p6-xml-test/regenerate/", import.meta.url));
const originals = join(scratch, "originals");
const fixtures = join(scratch, "fixtures");

type MadeUp = { activity: string; objectId: number; earlyStart: string };

const TOWER: MadeUp = { activity: "Pour tower slab", objectId: 3001, earlyStart: "2027-03-01T08:00:00" };
const GARAGE: MadeUp = { activity: "Pour garage slab", objectId: 4001, earlyStart: "2027-04-05T08:00:00" };
const CLINIC: MadeUp = { activity: "Pour clinic slab", objectId: 5001, earlyStart: "2027-05-03T08:00:00" };
const DOCK: MadeUp = { activity: "Pour dock slab", objectId: 6001, earlyStart: "2027-06-07T08:00:00" };

const exportOf = ({ activity, objectId, earlyStart }: MadeUp) => `<?xml version="1.0" encoding="UTF-8"?><APIBusinessObjects>
  <Project><Id>QX-77</Id><Name>Quarry Works</Name><OutOfSequenceScheduleType>Retained Logic</OutOfSequenceScheduleType>
    <Activity><EarlyStartDate>${earlyStart}</EarlyStartDate><Id>A100</Id><Name>${activity}</Name><ObjectId>${objectId}</ObjectId></Activity>
  </Project>
</APIBusinessObjects>`;

const addOriginal = (name: string, madeUp: MadeUp) => writeFileSync(join(originals, name), exportOf(madeUp));

const regenerate = () => regenerateFixtures({ originals, fixtures, forbidden: ["Zanzibar"] });

const fixtureFiles = () =>
  Object.fromEntries(readdirSync(fixtures).sort().map((name) => [name, readFileSync(join(fixtures, name)).toString("base64")]));

const activityIn = (fixture: string) => /<Name>(Pour .*)<\/Name>/.exec(gunzipSync(readFileSync(join(fixtures, `${fixture}.xml.gz`))).toString("utf8"))?.[1];

beforeEach(() => {
  rmSync(scratch, { recursive: true, force: true });
  mkdirSync(originals, { recursive: true });
  mkdirSync(fixtures, { recursive: true });
  addOriginal("m.xml", TOWER);
  addOriginal("n.xml", GARAGE);
  regenerate();
});

describe("CPM-141: rerunning the anonymizer keeps every fixture's number", () => {
  test("the first run numbers the originals by path", () => {
    assert.deepEqual([activityIn("p01"), activityIn("p02")], [TOWER.activity, GARAGE.activity]);
  });

  test("a new original that sorts first gets the next free number, and the existing fixtures keep every byte", () => {
    const before = fixtureFiles();
    addOriginal("a.xml", CLINIC);
    addOriginal("b.xml", DOCK);
    const regenerated = regenerate();
    assert.deepEqual(
      regenerated.map(({ fixture, original }) => [fixture, original]),
      [["p01", "m.xml"], ["p02", "n.xml"], ["p03", "a.xml"], ["p04", "b.xml"]],
    );
    const after = fixtureFiles();
    assert.deepEqual(Object.fromEntries(Object.keys(before).map((name) => [name, after[name]])), before);
    assert.deepEqual([activityIn("p03"), activityIn("p04")], [CLINIC.activity, DOCK.activity]);
  });

  test("a renamed original keeps its number", () => {
    const before = fixtureFiles();
    renameSync(join(originals, "n.xml"), join(originals, "a.xml"));
    regenerate();
    assert.deepEqual(fixtureFiles(), before);
  });

  test("an original that is gone, or changed since its fixture was made, stops the run before it writes anything", () => {
    const before = fixtureFiles();
    addOriginal("a.xml", CLINIC);
    rmSync(join(originals, "m.xml"));
    assert.throws(regenerate, /p01 matches no original/);
    addOriginal("m.xml", { ...TOWER, earlyStart: "2027-03-02T08:00:00" });
    assert.throws(regenerate, /p01 matches no original/);
    assert.deepEqual(fixtureFiles(), before);
  });

  test("two originals that hold the same schedule stop the run before it writes anything", () => {
    const before = fixtureFiles();
    addOriginal("a.xml", TOWER);
    assert.throws(regenerate, /a\.xml and m\.xml hold the same schedule/);
    assert.deepEqual(fixtureFiles(), before);
  });
});
