import type { Calculated } from "../src/schema/calculated.ts";

export { canonical } from "./canonical.ts";
export { calendarFor, momentFrom } from "../src/compiler/calendar.ts";
export type { Moment, WorkCalendar } from "../src/compiler/calendar.ts";
export { calculateWith as calculateWithPins } from "../src/compiler/calculate.ts";
export type { ActivityDates, Pin, Pins } from "../src/compiler/graph.ts";

function comparable(calculated: Calculated): string {
  const diagnostics = calculated.diagnostics.map(({ where: _where, text: _text, ...rest }) => JSON.stringify(rest)).sort();
  return JSON.stringify({ ...calculated, diagnostics });
}

export const sameCalculated = (a: Calculated, b: Calculated) => comparable(a) === comparable(b);

const PAIRS = 5;

export const MAX_TIME_RATIO = 30;

function medianOf(values: number[]): number {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? Number.NaN;
}

/** Milliseconds of CPU this process has used, which a busy machine doesn't stretch the way it stretches the clock on the wall. */
export function cpuMs(): number {
  const { user, system } = process.cpuUsage();
  return (user + system) / 1000;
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
