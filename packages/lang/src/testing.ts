import type { Compiled } from "./schema/compiled.ts";

export { canonical } from "./schema/canonical.ts";
export { calendarFor, momentFrom } from "./compiler/calendar.ts";
export type { Moment, WorkCalendar } from "./compiler/calendar.ts";
export { compileWith as compile } from "./compiler/compile.ts";
export type { ActivityDates, Pin, Pins } from "./compiler/graph.ts";

function comparable(compiled: Compiled): string {
  const diagnostics = compiled.diagnostics.map(({ where: _where, text: _text, ...rest }) => JSON.stringify(rest)).sort();
  return JSON.stringify({ ...compiled, diagnostics });
}

export const sameCompiled = (a: Compiled, b: Compiled) => comparable(a) === comparable(b);

const RUNS = 3;

function medianOf(values: number[]): number {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? Number.NaN;
}

export function timeRatio(small: () => void, big: () => void, now: () => number) {
  const medianMs = (run: () => void) => {
    run();
    return medianOf(
      Array.from({ length: RUNS }, () => {
        const start = now();
        run();
        return now() - start;
      }),
    );
  };
  const smallMs = medianMs(small);
  const bigMs = medianMs(big);
  return { smallMs, bigMs, ratio: bigMs / smallMs };
}
