import { mutationRun } from "./shared.mjs";

const p6 = (name) => `packages/p6-xml/test/${name}.test.ts`;

export default mutationRun({
  name: "compare",
  mutate: ["packages/p6-xml/src/compare/*.ts"],
  testsFastestFirst: [["compare", "compare-differences", "compare-conflicts", "compare-durations", "compare-expected-finish"].map(p6), [p6("p6-check"), p6("compare-random")]],
});
