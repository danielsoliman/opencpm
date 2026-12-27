import { mutationRun } from "./shared.mjs";

const p6 = (name) => `packages/p6-xml/test/${name}.test.ts`;

export default mutationRun({
  name: "p6-xml",
  mutate: ["read", "write", "calendarIds", "clashes", "items", "order", "p6FileError", "place", "print", "spellings", "values", "wbs"].map((name) => `packages/p6-xml/src/${name}.ts`),
  testsFastestFirst: [["messages", "items", "read", "write", "calendar-ids", "spellings", "limitations", "broken-fields", "broken-fields-messages", "ignored-values"].map(p6), [p6("xml-round-trip"), p6("p6-check")], [p6("guard"), p6("p6-schema"), p6("fixtures")]],
});
