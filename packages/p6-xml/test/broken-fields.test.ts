import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { READ_FIELDS, type ReadPath } from "../src/fields.ts";
import { importP6Xml } from "../src/read.ts";
import { BREAKS, firstFileWith, NEVER_STOP_AN_IMPORT, OUTCOMES, printed, UNBROKEN, withValueAt, type Outcome } from "./brokenFields.ts";

function outcomesOf(xml: string): Outcome[] {
  const { read, diagnostics } = importP6Xml(xml);
  return read ? ["loads"] : [...new Set(diagnostics.map((diagnostic) => diagnostic.code))];
}

const places = Object.keys(READ_FIELDS) as ReadPath[];

describe("the made-up files before anything is broken", () => {
  for (const { what, root, outcome } of UNBROKEN) {
    test(`${what}: ${outcome}`, () => assert.deepEqual(outcomesOf(printed(root)), [outcome]));
  }
});

describe("every place the import reads, broken six ways, is refused or ignored as the table says", () => {
  for (const place of places) {
    test(place, () => {
      const { root, at } = firstFileWith(place);
      const found = BREAKS.map(({ how, value }) => [how, outcomesOf(printed(withValueAt(root, at, value)))]);
      assert.deepEqual(found, BREAKS.map(({ how }, i) => [how, [OUTCOMES[place][i]]]));
    });
  }
});

test("only the fields the import never needs load however they're broken", () => {
  const alwaysLoad = places.filter((place) => OUTCOMES[place].every((outcome) => outcome === "loads"));
  assert.deepEqual(alwaysLoad, NEVER_STOP_AN_IMPORT);
});
