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
