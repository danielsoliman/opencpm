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

const PAIRS = 5;

export const MAX_TIME_RATIO = 30;

function medianOf(values: number[]): number {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? Number.NaN;
}

/** How many times as long `big` takes as `small`: the median over five pairs, each timed back to back after one warm-up of each, so a change in machine load between pairs slows both sides alike. */
export function timeRatio(small: () => void, big: () => void, now: () => number) {
  const timed = (run: () => void) => {
    const start = now();
    run();
    return now() - start;
  };
  small();
  big();
  const pairs = Array.from({ length: PAIRS }, () => ({ smallMs: timed(small), bigMs: timed(big) }));
  return {
    smallMs: medianOf(pairs.map((pair) => pair.smallMs)),
    bigMs: medianOf(pairs.map((pair) => pair.bigMs)),
    ratio: medianOf(pairs.map((pair) => pair.bigMs / pair.smallMs)),
  };
}
