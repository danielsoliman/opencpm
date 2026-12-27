import { actualsOf } from "./actuals.ts";
import type { Diagnostic, ErrorDiagnostic, Where } from "./diagnostic.ts";
import { sortDiagnostics, whereOf as at } from "./diagnostic.ts";
import { didYouMean } from "./didYouMean.ts";
import { SORT_ORDER, WEEKDAYS } from "./keywords.ts";
import { lengthInP6 } from "./limits.ts";
import type { Activity, Calendar, Period, Schedule, Source } from "./schedule.ts";
import { clockMinutes } from "./time.ts";

const describeWhere = (where: Where) => ("file" in where ? `${where.file}:${where.line}` : where.path);

const pathKey = (path: readonly string[]) => JSON.stringify(path);

function periodProblems(periods: readonly Period[], path: string, source: Source | undefined): ErrorDiagnostic[] {
  const problems: ErrorDiagnostic[] = [];
  let previousEnd = -1;
  periods.forEach((period, i) => {
    const start = clockMinutes(period.start);
    const end = clockMinutes(period.end);
    if (end <= start) {
      problems.push({ code: "C0403", where: at(source, `${path}[${i}]`), message: `Period ${period.start}-${period.end} ends before it starts` });
    } else if (start < previousEnd) {
      problems.push({ code: "C0403", where: at(source, `${path}[${i}]`), message: `Period ${period.start}-${period.end} overlaps or comes before the one ahead of it` });
    }
    previousEnd = Math.max(previousEnd, end);
  });
  return problems;
}

function calendarChecks(calendar: Calendar, i: number): ErrorDiagnostic[] {
  const path = `calendars[${i}]`;
  const problems = WEEKDAYS.flatMap((day) => periodProblems(calendar.week[day], `${path}.week.${day}`, calendar.source));
  if (WEEKDAYS.every((day) => calendar.week[day].length === 0)) {
    problems.push({ code: "C0404", where: at(calendar.source, `${path}.week`), message: `Calendar ${calendar.id} has no work in its week` });
  }
  const seenDates = new Set<string>();
  calendar.exceptions.forEach((exception, k) => {
    const exceptionPath = `${path}.exceptions[${k}]`;
    if (seenDates.has(exception.date)) {
      problems.push({ code: "C0405", where: at(calendar.source, `${exceptionPath}.date`), message: `${exception.date} has more than one exception` });
    }
    seenDates.add(exception.date);
    if (exception.kind === "work") problems.push(...periodProblems(exception.periods, `${exceptionPath}.periods`, calendar.source));
  });
  return problems;
}

function unnumberedBesideNumbered(sortOrders: readonly (number | undefined)[]): { numbered: number; unnumbered: number } | undefined {
  const numbered = sortOrders.findIndex((sortOrder) => sortOrder !== undefined);
  const unnumbered = sortOrders.findIndex((sortOrder) => sortOrder === undefined);
  return numbered === -1 || unnumbered === -1 ? undefined : { numbered, unnumbered };
}

const MIXED = "siblings all have one or none do";

export type CodeClash =
  | { kind: "codes with one name"; first: number; code: number }
  | { kind: "values alike"; code: number; first: number; value: number }
  | { kind: "value too long"; code: number; value: number }
  | { kind: "values with and without a sort order"; code: number; numbered: number; unnumbered: number }
  | { kind: "codes with and without a sort order"; numbered: number; unnumbered: number };

export function codeClashes(codes: Schedule["codes"]): CodeClash[] {
  const clashes: CodeClash[] = [];
  const codeNamed = new Map<string, number>();
  codes.forEach((definition, code) => {
    const first = codeNamed.get(definition.name);
    if (first === undefined) codeNamed.set(definition.name, code);
    else clashes.push({ kind: "codes with one name", first, code });

    const valueNamed = new Map<string, number>();
    definition.values.forEach((entry, value) => {
      const firstValue = valueNamed.get(entry.value);
      if (firstValue === undefined) valueNamed.set(entry.value, value);
      else clashes.push({ kind: "values alike", code, first: firstValue, value });
      if (definition.maxLength !== undefined && lengthInP6(entry.value) > definition.maxLength) clashes.push({ kind: "value too long", code, value });
    });

    const mixedValues = unnumberedBesideNumbered(definition.values.map((value) => value.sortOrder));
    if (mixedValues) clashes.push({ kind: "values with and without a sort order", code, ...mixedValues });
  });

  const mixedCodes = unnumberedBesideNumbered(codes.map((code) => code.sortOrder));
  if (mixedCodes) clashes.push({ kind: "codes with and without a sort order", ...mixedCodes });
  return clashes;
}

function codeChecks(schedule: Schedule): ErrorDiagnostic[] {
  const codeAt = (code: number) => schedule.codes[code]!;
  const valueAt = (code: number, value: number) => codeAt(code).values[value]!;
  const codeWhere = (code: number, field = "") => at(codeAt(code).source, `codes[${code}]${field}`);
  const valueWhere = (code: number, value: number, field = "") => at(valueAt(code, value).source, `codes[${code}].values[${value}]${field}`);

  return codeClashes(schedule.codes).map((clash): ErrorDiagnostic => {
    switch (clash.kind) {
      case "codes with one name":
        return { code: "C0514", where: codeWhere(clash.code, ".name"), message: `Code ${codeAt(clash.code).name} is also defined at ${describeWhere(codeWhere(clash.first, ".name"))}` };
      case "values alike":
        return {
          code: "C0515",
          where: valueWhere(clash.code, clash.value, ".value"),
          message: `Value ${valueAt(clash.code, clash.value).value} of code ${codeAt(clash.code).name} is also defined at ${describeWhere(valueWhere(clash.code, clash.first, ".value"))}`,
        };
      case "value too long": {
        const { name, maxLength } = codeAt(clash.code);
        const { value } = valueAt(clash.code, clash.value);
        return { code: "C0513", where: valueWhere(clash.code, clash.value, ".value"), message: `Value ${value} is ${lengthInP6(value)} characters long; code ${name} has max-length ${maxLength}` };
      }
      case "values with and without a sort order":
        return {
          code: "C0516",
          where: valueWhere(clash.code, clash.unnumbered),
          message: `Value ${valueAt(clash.code, clash.unnumbered).value} of code ${codeAt(clash.code).name} has no ${SORT_ORDER}, but ${valueAt(clash.code, clash.numbered).value} has one: ${MIXED}`,
        };
      case "codes with and without a sort order":
        return { code: "C0516", where: codeWhere(clash.unnumbered), message: `Code ${codeAt(clash.unnumbered).name} has no ${SORT_ORDER}, but code ${codeAt(clash.numbered).name} has one: ${MIXED}` };
    }
  });
}

export const holdsSeparator = (wbsCode: string, separator: string) => wbsCode.includes(".") || wbsCode.includes(separator);

function wbsNameChecks(schedule: Schedule): ErrorDiagnostic[] {
  const firstNamed = new Map<string, { name: string; where: Where }>();
  return schedule.wbs.flatMap(({ path, name, source }, i): ErrorDiagnostic[] => {
    const where = at(source, `wbs[${i}].path`);
    const first = firstNamed.get(pathKey(path));
    if (first) {
      return [{ code: "C0502", where, message: `WBS ${path.join(".")} is named ${JSON.stringify(name)} here and ${JSON.stringify(first.name)} at ${describeWhere(first.where)}` }];
    }
    firstNamed.set(pathKey(path), { name, where });
    return [];
  });
}

function activityChecks(
  activity: Activity,
  i: number,
  known: { calendars: ReadonlySet<string>; activities: ReadonlyMap<string, number>; wbsPaths: ReadonlySet<string>; codes: ReadonlyMap<string, readonly string[]> },
): ErrorDiagnostic[] {
  const path = `activities[${i}]`;
  const where = (field: string) => at(activity.source, `${path}${field}`);
  const problems: ErrorDiagnostic[] = [];

  if (activity.wbs.length > 0 && !known.wbsPaths.has(pathKey(activity.wbs))) {
    problems.push({ code: "C0503", where: where(".wbs"), message: `WBS ${activity.wbs.join(".")} is never named` });
  }
  if (activity.calendar !== undefined && !known.calendars.has(activity.calendar)) {
    problems.push({ code: "C0507", where: where(".calendar"), message: `Unknown calendar ${activity.calendar}` });
  }

  const codeTypes = new Set<string>();
  activity.codes.forEach((code, k) => {
    if (codeTypes.has(code.type)) {
      problems.push({ code: "C0510", where: where(`.codes[${k}].type`), message: `Code type ${code.type} is given twice` });
    }
    codeTypes.add(code.type);
    const values = known.codes.get(code.type);
    const suggest = (word: string, among: readonly string[]) => {
      const suggestion = didYouMean(word, among);
      return suggestion === undefined ? {} : { suggestion };
    };
    if (values === undefined) {
      problems.push({ code: "C0511", where: where(`.codes[${k}].type`), message: `Code ${code.type} isn't declared: no code file starts code ${code.type}`, ...suggest(code.type, [...known.codes.keys()]) });
    } else if (!values.includes(code.value)) {
      problems.push({ code: "C0512", where: where(`.codes[${k}].value`), message: `Code ${code.type} has no value ${code.value}`, ...suggest(code.value, values) });
    }
  });

  const links = new Set<string>();
  activity.predecessors.forEach((predecessor, j) => {
    const linkWhere = where(`.predecessors[${j}]`);
    if (predecessor.id === activity.id) {
      problems.push({ code: "C0602", where: linkWhere, message: `${activity.id} is its own predecessor` });
    } else if (!known.activities.has(predecessor.id)) {
      problems.push({ code: "C0601", where: linkWhere, message: `Unknown predecessor ${predecessor.id}` });
    }
    const link = `${predecessor.id} ${predecessor.type}`;
    if (links.has(link)) {
      problems.push({ code: "C0603", where: linkWhere, message: `${link} is given twice` });
    }
    links.add(link);
  });

  const actuals = actualsOf(activity);
  if (actuals.status === "complete" && actuals.finish < actuals.start) {
    problems.push({
      code: "C0702",
      where: where(".progress.actualFinish"),
      message: `Actual finish ${actuals.finish} is before actual start ${actuals.start}`,
    });
  }
  return problems;
}

function logicLoops(activities: readonly Activity[], indexOf: ReadonlyMap<string, number>): number[][] {
  const successors: number[][] = activities.map(() => []);
  activities.forEach((activity, i) => {
    for (const predecessor of activity.predecessors) {
      const from = indexOf.get(predecessor.id);
      if (from !== undefined && from !== i) successors[from]!.push(i);
    }
  });

  const order = new Array<number>(activities.length).fill(-1);
  const low = new Array<number>(activities.length).fill(0);
  const onStack = new Array<boolean>(activities.length).fill(false);
  const stack: number[] = [];
  const loops: number[][] = [];
  let counter = 0;

  for (let root = 0; root < activities.length; root++) {
    if (order[root] !== -1) continue;
    const work: { node: number; next: number }[] = [{ node: root, next: 0 }];
    order[root] = low[root] = counter++;
    stack.push(root);
    onStack[root] = true;
    while (work.length > 0) {
      const frame = work[work.length - 1]!;
      const edges = successors[frame.node]!;
      if (frame.next < edges.length) {
        const to = edges[frame.next++]!;
        if (order[to] === -1) {
          order[to] = low[to] = counter++;
          stack.push(to);
          onStack[to] = true;
          work.push({ node: to, next: 0 });
        } else if (onStack[to]) {
          low[frame.node] = Math.min(low[frame.node]!, order[to]!);
        }
        continue;
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent) low[parent.node] = Math.min(low[parent.node]!, low[frame.node]!);
      if (low[frame.node] === order[frame.node]) {
        const component: number[] = [];
        let member: number;
        do {
          member = stack.pop()!;
          onStack[member] = false;
          component.push(member);
        } while (member !== frame.node);
        if (component.length > 1) loops.push(component.sort((a, b) => a - b));
      }
    }
  }
  return loops;
}

export function projectChecks(schedule: Schedule): Diagnostic[] {
  const problems: ErrorDiagnostic[] = [];
  const report = (code: ErrorDiagnostic["code"], where: Where, message: string) => problems.push({ code, where, message });

  const calendarAt = new Map<string, Where>();
  schedule.calendars.forEach((calendar, i) => {
    const where = at(calendar.source, `calendars[${i}].id`);
    const first = calendarAt.get(calendar.id);
    if (first) report("C0401", where, `Calendar ${calendar.id} is also defined at ${describeWhere(first)}`);
    else calendarAt.set(calendar.id, where);
    problems.push(...calendarChecks(calendar, i));
  });
  if (!calendarAt.has(schedule.project.calendar)) {
    report("C0301", at(schedule.project.source, "project.calendar"), `Unknown calendar ${schedule.project.calendar}`);
  }

  problems.push(...wbsNameChecks(schedule));
  const wbsPaths = new Set(schedule.wbs.map((node) => pathKey(node.path)));
  schedule.wbs.forEach((node, i) => {
    node.path.forEach((code, j) => {
      if (holdsSeparator(code, schedule.project.wbsSeparator)) {
        report("C0509", at(node.source, `wbs[${i}].path[${j}]`), `WBS code "${code}" contains "." or the WBS separator "${schedule.project.wbsSeparator}"`);
      }
    });
  });
  schedule.wbs.forEach((node, i) => {
    const parent = node.path.slice(0, -1);
    if (parent.length > 0 && !wbsPaths.has(pathKey(parent))) {
      report("C0504", at(node.source, `wbs[${i}].path`), `Parent WBS ${parent.join(".")} of ${node.path.join(".")} is never named`);
    }
  });
  const siblingsOf = new Map<string, number[]>();
  schedule.wbs.forEach((node, i) => {
    const parent = pathKey(node.path.slice(0, -1));
    siblingsOf.set(parent, [...(siblingsOf.get(parent) ?? []), i]);
  });
  for (const siblings of siblingsOf.values()) {
    const mixed = unnumberedBesideNumbered(siblings.map((i) => schedule.wbs[i]!.sortOrder));
    if (!mixed) continue;
    const unnumbered = siblings[mixed.unnumbered]!;
    const node = schedule.wbs[unnumbered]!;
    report(
      "C0516",
      at(node.source, `wbs[${unnumbered}]`),
      `WBS ${node.path.join(".")} has no ${SORT_ORDER}, but ${schedule.wbs[siblings[mixed.numbered]!]!.path.join(".")} beside it has one: ${MIXED}`,
    );
  }

  problems.push(...codeChecks(schedule));

  const activityAt = new Map<string, Where>();
  const indexOf = new Map<string, number>();
  schedule.activities.forEach((activity, i) => {
    const where = at(activity.source, `activities[${i}].id`);
    const first = activityAt.get(activity.id);
    if (first) report("C0501", where, `Activity ID ${activity.id} is also used at ${describeWhere(first)}`);
    else {
      activityAt.set(activity.id, where);
      indexOf.set(activity.id, i);
    }
  });

  const codes = new Map(schedule.codes.map((code) => [code.name, code.values.map((value) => value.value)]));
  const known = { calendars: new Set(calendarAt.keys()), activities: indexOf, wbsPaths, codes };
  schedule.activities.forEach((activity, i) => problems.push(...activityChecks(activity, i, known)));

  for (const loop of logicLoops(schedule.activities, indexOf)) {
    const first = loop[0]!;
    const ids = loop.map((i) => schedule.activities[i]!.id).sort();
    report("C0604", at(schedule.activities[first]!.source, `activities[${first}]`), `Logic loop through ${ids.join(", ")}`);
  }

  return sortDiagnostics(problems);
}
