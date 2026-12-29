import { momentFrom, twentyFourHourCalendar, workCalendar, type Moment, type WorkCalendar } from "../../src/compiler/calendar.ts";
import type { ActivityResult, Calculated, Driver } from "../../src/schema/calculated.ts";
import type { ActivityId, CalendarId } from "../../src/schema/ids.ts";
import { RELATIONSHIP_TYPES } from "../../src/schema/keywords.ts";
import type { Activity, Predecessor, Schedule } from "../../src/schema/schedule.ts";
import { localDateTimeFromMinutes } from "../../src/schema/time.ts";

type End = "start" | "finish";
type Dates = Record<End, Moment>;
type Limit = { end: End; at: Moment; from: string };
type Snap = (at: Moment) => Moment;
type LevelOfEffortResult = Extract<ActivityResult, { result: "level-of-effort" }>;

const PREDECESSOR_END = { FS: "finish", SS: "start", FF: "finish", SF: "start" } as const satisfies Record<Predecessor["type"], End>;
const SUCCESSOR_END = { FS: "start", SS: "start", FF: "finish", SF: "finish" } as const satisfies Record<Predecessor["type"], End>;

const hasLateDatesOnly = (activity: Activity) => activity.constraint?.kind === "as-late-as-possible";

type Tie = { levelOfEffort: ActivityId; other: Activity; otherEnd: End };

const isOpenLevelOfEffort = ({ kind, progress }: Activity) => kind === "level-of-effort" && progress.status !== "complete";
const hasActualDateAt = ({ progress }: Activity, end: End) => progress.status === "complete" || (progress.status === "in-progress" && end === "start");

function levelsOfEffortWithoutDates({ activities }: Schedule): ReadonlySet<ActivityId> {
  const byId = new Map(activities.map((activity) => [activity.id, activity]));
  const ties = activities.flatMap((successor) =>
    successor.predecessors.flatMap(({ id, type }): Tie[] => {
      const predecessor = byId.get(id)!;
      const fromSuccessor = isOpenLevelOfEffort(successor) ? [{ levelOfEffort: successor.id, other: predecessor, otherEnd: PREDECESSOR_END[type] }] : [];
      const fromPredecessor = isOpenLevelOfEffort(predecessor) ? [{ levelOfEffort: predecessor.id, other: successor, otherEnd: SUCCESSOR_END[type] }] : [];
      return [...fromSuccessor, ...fromPredecessor];
    }),
  );
  const neighbors = new Map<ActivityId, ActivityId[]>(activities.map(({ id }) => [id, []]));
  for (const { levelOfEffort, other } of ties) if (isOpenLevelOfEffort(other)) neighbors.get(levelOfEffort)!.push(other.id);
  const without = new Set(ties.filter(({ other, otherEnd }) => hasLateDatesOnly(other) && !hasActualDateAt(other, otherEnd)).map(({ levelOfEffort }) => levelOfEffort));
  for (const id of without) for (const neighbor of neighbors.get(id)!) without.add(neighbor);
  return without;
}

function resultExpectedOf(activity: Activity, withoutDates: ReadonlySet<ActivityId>): ActivityResult["result"] {
  if (activity.kind === "level-of-effort") return withoutDates.has(activity.id) ? "not-calculated" : "level-of-effort";
  if (activity.progress.status === "complete") return "complete";
  return hasLateDatesOnly(activity) ? "late-only" : "scheduled";
}

function expectedFinishOf({ progress }: Activity): Moment | undefined {
  return "expectedFinish" in progress && progress.expectedFinish !== undefined ? momentFrom(progress.expectedFinish) : undefined;
}

function typedWork(activity: Activity): number {
  if (activity.kind !== "activity") return 0;
  return activity.progress.status === "in-progress" ? (activity.progress.remaining ?? 0) : activity.duration;
}

const earlyOf = (result: ActivityResult): Dates | undefined =>
  result.result === "scheduled" ? { start: momentFrom(result.earlyStart), finish: momentFrom(result.earlyFinish) } : undefined;

const lateOf = (result: ActivityResult): Dates | undefined =>
  result.result === "scheduled" || result.result === "late-only" ? { start: momentFrom(result.lateStart), finish: momentFrom(result.lateFinish) } : undefined;

function actualsOf({ progress }: Activity): Dates | undefined {
  if (progress.status !== "complete") return undefined;
  if ("at" in progress) return { start: momentFrom(progress.at), finish: momentFrom(progress.at) };
  return { start: momentFrom(progress.actualStart), finish: momentFrom(progress.actualFinish) };
}

function earlySnap(activity: Activity, work: number, calendar: WorkCalendar, end: End): Snap {
  const standsAtAFinish = work > 0 ? end === "finish" : activity.kind === "milestone" && activity.edge === "finish";
  return standsAtAFinish ? calendar.nextFinish : calendar.nextStart;
}

function lateSnap(activity: Activity, work: number, calendar: WorkCalendar, end: End): Snap {
  const standsAtAStart = work > 0 ? end === "start" : activity.kind === "milestone" && activity.edge === "start";
  return standsAtAStart ? calendar.prevStart : calendar.prevFinish;
}

const relationshipName = (predecessor: string, type: Predecessor["type"]) => `${predecessor} ${type}`;
const driverName = (driver: Driver) => (driver.kind === "relationship" ? relationshipName(driver.predecessor, driver.type) : driver.kind);

export function brokenRules(schedule: Schedule, calculated: Calculated): string[] {
  if (!calculated.calculated) return ["The schedule isn't calculated"];
  const { project } = schedule;
  const { options } = project;
  const dataDate = momentFrom(project.dataDate);
  const broken: string[] = [];

  const calendars = new Map<CalendarId, WorkCalendar>(schedule.calendars.map((calendar) => [calendar.id, workCalendar(calendar)]));
  const calendarOf = (activity: Activity) => calendars.get(activity.calendar ?? project.calendar)!;
  const activities = new Map<ActivityId, Activity>(schedule.activities.map((activity) => [activity.id, activity]));
  const results = new Map<ActivityId, ActivityResult>(calculated.activities.map((result) => [result.id, result]));
  const successors = new Map<ActivityId, { successor: Activity; link: Predecessor }[]>(schedule.activities.map(({ id }) => [id, []]));
  for (const successor of schedule.activities) for (const link of successor.predecessors) successors.get(link.id)!.push({ successor, link });

  const carries = new Map<ActivityId, boolean>();
  function carriesLogic(activity: Activity): boolean {
    if (options.outOfSequence !== "retained-logic" || activity.progress.status !== "complete" || activity.kind === "level-of-effort") return false;
    let known = carries.get(activity.id);
    if (known === undefined) {
      known = activity.predecessors.some(({ id }) => {
        const predecessor = activities.get(id)!;
        return predecessor.kind !== "level-of-effort" && (predecessor.progress.status !== "complete" || carriesLogic(predecessor));
      });
      carries.set(activity.id, known);
    }
    return known;
  }

  function restrains(predecessor: Activity, { type }: Predecessor, successor: Activity): boolean {
    if (predecessor.kind === "level-of-effort" || successor.kind === "level-of-effort") return false;
    if (successor.progress.status === "complete") return carriesLogic(successor);
    if (successor.progress.status === "not-started" || options.outOfSequence === "retained-logic") return true;
    return SUCCESSOR_END[type] === "finish";
  }

  function lagCalendar(predecessor: Activity, successor: Activity): WorkCalendar {
    const byOption = {
      predecessor: () => calendarOf(predecessor),
      successor: () => calendarOf(successor),
      "24-hour": twentyFourHourCalendar,
      "project-default": () => calendars.get(project.calendar)!,
    };
    return byOption[options.lagCalendar]();
  }

  function lagBegan(predecessor: Activity, { type }: Predecessor): Moment | undefined {
    const end = PREDECESSOR_END[type];
    if (predecessor.progress.status === "in-progress") return end === "start" ? momentFrom(predecessor.progress.actualStart) : undefined;
    return actualsOf(predecessor)?.[end];
  }

  function lagLeft(predecessor: Activity, link: Predecessor, successor: Activity): number {
    const began = lagBegan(predecessor, link);
    if (began === undefined || (predecessor.progress.status === "complete" && !carriesLogic(predecessor))) return link.lag;
    const usedUp = lagCalendar(predecessor, successor).workBetween(began, dataDate);
    return Math.max(0, link.lag - Math.max(0, usedUp));
  }

  function lagFedForward(predecessor: Activity, link: Predecessor, successor: Activity): number {
    const droppedByP6 = successor.progress.status === "complete" && lagBegan(predecessor, link) !== undefined;
    return droppedByP6 ? 0 : lagLeft(predecessor, link, successor);
  }

  function datesFedForward(predecessor: Activity): Dates | undefined {
    if (carriesLogic(predecessor)) {
      const at = carriedEarly(predecessor);
      return at === undefined ? undefined : { start: at, finish: at };
    }
    const actuals = actualsOf(predecessor);
    if (!actuals) return earlyOf(results.get(predecessor.id)!);
    return { start: Math.min(actuals.start, dataDate) as Moment, finish: Math.min(actuals.finish, dataDate) as Moment };
  }

  function fedForward(predecessor: Activity, link: Predecessor, successor: Activity): Moment | undefined {
    const dates = datesFedForward(predecessor);
    if (!dates) return undefined;
    return lagCalendar(predecessor, successor).walk(dates[PREDECESSOR_END[link.type]], lagFedForward(predecessor, link, successor));
  }

  const carriedEarlies = new Map<ActivityId, Moment | undefined>();
  function carriedEarly(activity: Activity): Moment | undefined {
    if (!carriedEarlies.has(activity.id)) {
      const limits = activity.predecessors.flatMap((link) => {
        const predecessor = activities.get(link.id)!;
        return restrains(predecessor, link, activity) ? [fedForward(predecessor, link, activity)] : [];
      });
      carriedEarlies.set(activity.id, limits.includes(undefined) ? undefined : (Math.max(dataDate, ...(limits as Moment[])) as Moment));
    }
    return carriedEarlies.get(activity.id);
  }

  const anchor = project.finishBy ?? calculated.project.finish;
  const carriedLates = new Map<ActivityId, Moment | undefined>();
  function carriedLate(activity: Activity): Moment | undefined {
    if (anchor === undefined) return undefined;
    if (!carriedLates.has(activity.id)) {
      const limits = successors.get(activity.id)!.flatMap(({ successor, link }) => (restrains(activity, link, successor) ? (fedBack(activity, link, successor) ?? []) : []));
      carriedLates.set(activity.id, Math.min(momentFrom(anchor), ...limits) as Moment);
    }
    return carriedLates.get(activity.id);
  }

  function datesFedBack(successor: Activity): Dates | undefined {
    if (!carriesLogic(successor)) return lateOf(results.get(successor.id)!);
    const at = carriedLate(successor);
    return at === undefined ? undefined : { start: at, finish: at };
  }

  function fedBack(predecessor: Activity, link: Predecessor, successor: Activity): Moment | undefined {
    const dates = datesFedBack(successor);
    return dates && lagCalendar(predecessor, successor).walk(dates[SUCCESSOR_END[link.type]], -lagLeft(predecessor, link, successor));
  }

  function workLeft(activity: Activity, reportedMinutes: number): number {
    const expectedFinish = expectedFinishOf(activity);
    if (expectedFinish === undefined || activity.kind === "milestone") return typedWork(activity);
    const { constraint } = activity;
    const startConstraint = activity.progress.status === "not-started" && (constraint?.kind === "start-on" || constraint?.kind === "start-on-or-after") ? [momentFrom(constraint.at)] : [];
    const starts = activity.predecessors.flatMap((link) => {
      const predecessor = activities.get(link.id)!;
      return restrains(predecessor, link, activity) && SUCCESSOR_END[link.type] === "start" ? [fedForward(predecessor, link, activity)] : [];
    });
    const known = starts.filter((at) => at !== undefined);
    const calendar = calendarOf(activity);
    const most = Math.max(0, calendar.workBetween(calendar.nextStart(Math.max(dataDate, ...startConstraint, ...known) as Moment), expectedFinish));
    return known.length === starts.length ? most : Math.min(most, reportedMinutes);
  }

  function noEarlierThan(activity: Activity, work: number, early: Dates, reported: readonly string[]): Limit[] {
    const limits: Limit[] = [{ end: "start", at: dataDate, from: "data-date" }];
    for (const link of activity.predecessors) {
      const predecessor = activities.get(link.id)!;
      if (!restrains(predecessor, link, activity)) continue;
      const end = SUCCESSOR_END[link.type];
      const from = relationshipName(link.id, link.type);
      const at = fedForward(predecessor, link, activity);
      if (at !== undefined) limits.push({ end, at, from });
      else if (reported.includes(from)) limits.push({ end, at: early[end], from });
    }
    const expectedFinish = expectedFinishOf(activity);
    if (expectedFinish !== undefined && activity.kind === "milestone") limits.push({ end: "finish", at: expectedFinish, from: "expected-finish" });
    if (expectedFinish !== undefined && work > 0) limits.push({ end: "finish", at: calendarOf(activity).prevFinish(expectedFinish), from: "expected-finish" });
    const { constraint } = activity;
    if (activity.progress.status !== "not-started") return limits;
    if (constraint?.kind === "start-on" || constraint?.kind === "start-on-or-after") {
      limits.push({ end: "start", at: momentFrom(constraint.at), from: "constraint" });
    }
    if (expectedFinish === undefined && (constraint?.kind === "finish-on" || constraint?.kind === "finish-on-or-after")) {
      const at = momentFrom(constraint.at);
      limits.push({ end: "finish", at: work > 0 ? calendarOf(activity).prevFinish(at) : at, from: "constraint" });
    }
    return limits;
  }

  function noLaterThan(activity: Activity, late: Dates, early: Dates | undefined): Limit[] {
    const limits: Limit[] = [];
    const finishBy = project.finishBy ?? calculated.project.finish;
    if (finishBy !== undefined) limits.push({ end: "finish", at: momentFrom(finishBy), from: "project finish" });
    const links = successors.get(activity.id)!;
    if (options.openEndsCritical && links.length === 0) limits.push({ end: "finish", at: early?.finish ?? late.finish, from: "open end" });
    for (const { successor, link } of links) {
      const at = restrains(activity, link, successor) ? fedBack(activity, link, successor) : undefined;
      if (at !== undefined) limits.push({ end: PREDECESSOR_END[link.type], at, from: `${link.type} ${successor.id}` });
    }
    const { constraint } = activity;
    if ((constraint?.kind === "start-on" || constraint?.kind === "start-on-or-before") && activity.progress.status === "not-started") {
      limits.push({ end: "start", at: momentFrom(constraint.at), from: "constraint" });
    }
    if (constraint?.kind === "finish-on" || constraint?.kind === "finish-on-or-before") limits.push({ end: "finish", at: momentFrom(constraint.at), from: "constraint" });
    return limits;
  }

  function linkedEarlyDate(other: Activity, end: End, as: "predecessor" | "successor"): Moment | undefined {
    const result = results.get(other.id)!;
    if (result.result === "level-of-effort") {
      if (as === "successor") return undefined;
      if (result.status === "complete") return momentFrom(end === "start" ? result.actualStart : result.actualFinish);
      if (result.status === "in-progress" && end === "start") return momentFrom(result.actualStart);
      return momentFrom(end === "start" ? result.earlyStart : result.earlyFinish);
    }
    const { progress } = other;
    if (progress.status === "in-progress" && end === "start") return momentFrom(progress.actualStart);
    return (actualsOf(other) ?? earlyOf(result))?.[end];
  }

  const latestDate = project.finishBy ?? calculated.project.finish ?? project.dataDate;
  const allowedByWhatFollows = new Map<ActivityId, Moment>();
  function lateDateOfCompleteWork(complete: Activity): Moment {
    let allowed = allowedByWhatFollows.get(complete.id);
    if (allowed === undefined) {
      allowed = momentFrom(latestDate);
      for (const { successor, link } of successors.get(complete.id)!) {
        if (successor.kind === "level-of-effort") continue;
        const from = successor.progress.status === "complete" ? lateDateOfCompleteWork(successor) : lateOf(results.get(successor.id)!)![SUCCESSOR_END[link.type]];
        const lags = lagCalendar(complete, successor);
        const daysGone = lags.workBetween(actualsOf(complete)![PREDECESSOR_END[link.type]], dataDate);
        const left = daysGone <= 0 ? Math.max(0, link.lag) : Math.max(0, link.lag - daysGone);
        const at = lags.walk(from, -left);
        if (at < allowed) allowed = at;
      }
      allowedByWhatFollows.set(complete.id, allowed);
    }
    return allowed;
  }

  function linkedLateDate(other: Activity, end: End, as: "predecessor" | "successor"): Moment | undefined {
    const result = results.get(other.id)!;
    const retained = options.outOfSequence === "retained-logic";
    if (result.result === "level-of-effort") {
      if (as === "predecessor" || (result.status === "complete" && retained)) return undefined;
      if (result.status === "complete") return momentFrom(end === "start" ? result.actualStart : result.actualFinish);
      if (result.status === "in-progress" && end === "start") return momentFrom(result.actualStart);
      return momentFrom(end === "start" ? result.lateStart : result.lateFinish);
    }
    if (other.kind === "level-of-effort" || !hasActualDateAt(other, end)) return lateOf(result)?.[end];
    if (end === "finish" || !retained) return linkedEarlyDate(other, end, as);
    return other.progress.status === "complete" ? lateDateOfCompleteWork(other) : lateOf(result)!.start;
  }

  function levelOfEffortExpected(activity: Activity): LevelOfEffortResult {
    const { id, progress } = activity;
    const calendar = calendarOf(activity);
    const shown = localDateTimeFromMinutes;
    const hours = (from: Moment, to: Moment) => calendar.workBetween(from, to) / 60;
    const durations = (remaining: number, actual: number) => ({ remainingHours: remaining / 60, actualHours: actual / 60, atCompletionHours: (remaining + actual) / 60 });
    const own = { id, result: "level-of-effort" } as const;
    if (progress.status === "complete") {
      const { start, finish } = actualsOf(activity)!;
      const worked = durations(0, calendar.workBetween(start, finish));
      return { ...own, status: "complete", actualStart: shown(start), actualFinish: shown(finish), durations: worked, startSetBy: [{ kind: "typed" }], finishSetBy: [{ kind: "typed" }] };
    }

    const ends = [
      ...activity.predecessors.map((link) => {
        const other = activities.get(link.id)!;
        return { kind: "predecessor" as const, other, type: link.type, otherEnd: PREDECESSOR_END[link.type], sets: SUCCESSOR_END[link.type], move: (at: Moment) => lagCalendar(other, activity).walk(at, link.lag) };
      }),
      ...successors.get(id)!.map(({ successor: other, link }) => ({
        kind: "successor" as const,
        other,
        type: link.type,
        otherEnd: SUCCESSOR_END[link.type],
        sets: PREDECESSOR_END[link.type],
        move: (at: Moment) => lagCalendar(activity, other).walk(at, -link.lag),
      })),
    ].sort((a, b) => a.kind.localeCompare(b.kind) || (a.other.id < b.other.id ? -1 : a.other.id > b.other.id ? 1 : RELATIONSHIP_TYPES.indexOf(a.type) - RELATIONSHIP_TYPES.indexOf(b.type)));
    const datesFor = (sets: End, dateOf: typeof linkedEarlyDate) =>
      ends.flatMap(({ kind, other, type, otherEnd, sets: end, move }) => {
        const at = end === sets ? dateOf(other, otherEnd, kind) : undefined;
        return at === undefined ? [] : [{ at: move(at), by: { kind, activity: other.id, type } }];
      });
    const least = (dates: readonly { at: Moment }[]) => Math.min(...dates.map(({ at }) => at)) as Moment;
    const most = (dates: readonly { at: Moment }[]) => Math.max(...dates.map(({ at }) => at)) as Moment;

    const starts = datesFor("start", linkedEarlyDate);
    const finishes = datesFor("finish", linkedEarlyDate);
    const typedStart = progress.status === "in-progress" ? momentFrom(progress.actualStart) : undefined;
    const start = starts.length > 0 ? least(starts) : (typedStart ?? dataDate);
    const nothingSetsTheStart = starts.length === 0 && typedStart === undefined;
    const started = start < dataDate;
    const finishedWork = finishes.length > 0 && most(finishes) < dataDate;

    const startUsed = started ? start : calendar.nextStart(start);
    const givesTheStart = starts.filter(({ at }) => (started ? at : calendar.nextStart(at)) === startUsed).map(({ by }) => by);
    const startSetBy: LevelOfEffortResult["startSetBy"] = starts.length > 0 ? givesTheStart : [{ kind: typedStart === undefined ? "data-date" : "typed" }];
    const finishSetByWhat = (used: Moment, asWorkTime: Snap): LevelOfEffortResult["finishSetBy"] => {
      const gives = finishes.filter(({ at }) => [at, asWorkTime(at)].includes(used)).map(({ by }) => by);
      return gives.length > 0 ? gives : [{ kind: "own-start" }];
    };

    if (finishedWork && (started || nothingSetsTheStart)) {
      const finish = Math.max(most(finishes), startUsed) as Moment;
      const worked = durations(0, calendar.workBetween(startUsed, finish));
      return { ...own, status: "complete", actualStart: shown(startUsed), actualFinish: shown(finish), durations: worked, startSetBy, finishSetBy: finishSetByWhat(finish, (at) => at) };
    }

    const earlyStart = calendar.nextStart(Math.max(start, dataDate) as Moment);
    const earlyFinish = finishes.length > 0 ? (Math.max(calendar.prevFinish(most(finishes)), earlyStart) as Moment) : earlyStart;
    const lateFinishes = datesFor("finish", linkedLateDate);
    const lateStarts = datesFor("start", linkedLateDate);
    const lateFinish = calendar.prevFinish(Math.min(momentFrom(latestDate), lateFinishes.length > 0 ? most(lateFinishes) : Infinity) as Moment);
    const lateStart = lateStarts.length > 0 ? (Math.min(calendar.nextStart(least(lateStarts)), lateFinish) as Moment) : lateFinish;
    const floats = { start: hours(earlyStart, lateStart), finish: hours(earlyFinish, lateFinish) };
    const open = {
      ...own,
      earlyStart: shown(earlyStart),
      earlyFinish: shown(earlyFinish),
      lateStart: shown(lateStart),
      lateFinish: shown(lateFinish),
      totalFloatHours: options.totalFloat === "smallest" ? Math.min(floats.start, floats.finish) : floats[options.totalFloat],
      durations: durations(calendar.workBetween(earlyStart, earlyFinish), started ? calendar.workBetween(start, dataDate) : 0),
      startSetBy,
      finishSetBy: finishSetByWhat(earlyFinish, calendar.prevFinish),
    };
    return started ? { ...open, status: "in-progress", actualStart: shown(start) } : { ...open, status: "not-started" };
  }

  function checkLevelOfEffort(activity: Activity, result: LevelOfEffortResult) {
    const expected = new Map<string, unknown>(Object.entries(levelOfEffortExpected(activity)));
    const reported = new Map<string, unknown>(Object.entries(result));
    for (const field of new Set([...expected.keys(), ...reported.keys()])) {
      const [theirs, ours] = [JSON.stringify(reported.get(field)), JSON.stringify(expected.get(field))];
      if (theirs !== ours) broken.push(`${activity.id}: ${field} is ${theirs}, not ${ours}`);
    }
  }

  function checkDates(activity: Activity, work: number, name: "early" | "late", dates: Dates, holding: readonly Limit[]) {
    if (dates.start > dates.finish) broken.push(`${activity.id}: ${name} start is after ${name} finish`);
    const { walk } = calendarOf(activity);
    const fits = { start: walk(dates.start, work) === dates.finish, finish: walk(dates.finish, -work) === dates.start };
    if (holding.length === 0) broken.push(`${activity.id}: nothing holds its ${name} dates`);
    else if (!holding.some(({ end }) => fits[end])) broken.push(`${activity.id}: ${name} start and ${name} finish aren't its duration apart`);
  }

  const withoutDates = levelsOfEffortWithoutDates(schedule);
  for (const activity of schedule.activities) {
    const { id } = activity;
    const result = results.get(id);
    const expectedResult = resultExpectedOf(activity, withoutDates);
    if (result?.result !== expectedResult) {
      broken.push(`${id}: the result is ${result?.result ?? "missing"}, not ${expectedResult}`);
      continue;
    }
    if (result.result === "level-of-effort") checkLevelOfEffort(activity, result);
    if (result.result !== "scheduled" && result.result !== "late-only") continue;
    const { remainingHours } = result.durations;
    const work = workLeft(activity, Math.round(remainingHours * 60));
    if (remainingHours !== work / 60) broken.push(`${id}: ${remainingHours} hours remain, not ${work / 60}`);
    const calendar = calendarOf(activity);
    const early = earlyOf(result);
    const late = lateOf(result);

    if (early && result.result === "scheduled") {
      const reported = result.drivenBy.map(driverName);
      const limits = noEarlierThan(activity, work, early, reported).map((limit) => ({ ...limit, at: earlySnap(activity, work, calendar, limit.end)(limit.at) }));
      for (const { end, at, from } of limits) if (early[end] < at) broken.push(`${id}: early ${end} is before ${from} allows`);
      const driving = limits.filter(({ end, at }) => early[end] === at);
      checkDates(activity, work, "early", early, driving);
      const expected = driving.map(({ from }) => from);
      if (reported.sort().join() !== expected.sort().join()) broken.push(`${id}: driven by ${reported.join(", ") || "nothing"}, but its early dates sit on ${expected.join(", ") || "nothing"}`);
    }

    if (late) {
      const limits = noLaterThan(activity, late, early).map((limit) => ({ ...limit, at: lateSnap(activity, work, calendar, limit.end)(limit.at) }));
      for (const { end, at, from } of limits) if (late[end] > at) broken.push(`${id}: late ${end} is after ${from} allows`);
      checkDates(activity, work, "late", late, limits.filter(({ end, at }) => late[end] === at));
    }
  }

  const earlyFinishes = calculated.activities.flatMap((result) => earlyOf(result)?.finish ?? []);
  const finish = calculated.project.finish === undefined ? undefined : momentFrom(calculated.project.finish);
  const hasUnseenEarlyDates = calculated.activities.some((result) => result.result === "late-only");
  if (finish === undefined) {
    if (hasUnseenEarlyDates || earlyFinishes.length > 0) broken.push("The project has no finish");
  } else {
    if (earlyFinishes.some((earlyFinish) => earlyFinish > finish)) broken.push("The project finish is before an early finish");
    if (!hasUnseenEarlyDates && !earlyFinishes.includes(finish)) broken.push("The project finish isn't any activity's early finish");
  }
  return broken;
}
