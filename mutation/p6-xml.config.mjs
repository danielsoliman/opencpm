import { mutationRun } from "./shared.mjs";

const p6 = (name) => `packages/p6-xml/test/${name}.test.ts`;

export default mutationRun({
  name: "p6-xml",
  mutate: ["read", "write", "calendarIds", "order", "print", "spellings", "wbs"].map((name) => `packages/p6-xml/src/${name}.ts`),
  testsFastestFirst: [["read", "write", "calendar-ids", "spellings", "limitations", "broken-fields", "ignored-values"].map(p6), [p6("xml-round-trip"), p6("p6-check")], [p6("guard"), p6("p6-schema"), p6("fixtures")]],
});
