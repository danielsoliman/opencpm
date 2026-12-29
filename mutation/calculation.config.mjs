import { mutationRun } from "./shared.mjs";

const lang = (name) => `packages/lang/test/${name}.test.ts`;
const p6 = (name) => `packages/p6-xml/test/${name}.test.ts`;

export default mutationRun({
  name: "calculation",
  mutate: ["packages/lang/src/compiler/*.ts"],
  testsFastestFirst: [
    ["passes", "level-of-effort", "relationships", "expected-finish", "driving", "durations", "float", "rollups", "actuals", "limitations", "date-range", "lag-calendar", "project-calendar", "calculated-json", "work-time"].map(lang),
    [lang("calendar"), lang("calculation-rules"), p6("p6-check"), p6("primavera-cloud"), p6("p6-professional"), p6("level-of-effort"), p6("calculation-rules")],
    ["round-trip", "project-checks", "activities", "values", "display-order", "one-way", "p6-limits", "language-samples"].map(lang).concat("packages/opencpm/test/readme.test.ts"),
  ],
});
