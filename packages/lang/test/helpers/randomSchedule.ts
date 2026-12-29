import assert from "node:assert/strict";
import * as fc from "fast-check";
import { DATED_CONSTRAINT_KINDS, LAG_CALENDARS, MILESTONE_EDGES, RELATIONSHIP_TYPES, TOTAL_FLOAT } from "../../src/schema/keywords.ts";
import { readSchedule, readShape } from "../../src/schema/readSchedule.ts";
import type { Schedule, ScheduleInput } from "../../src/schema/schedule.ts";
import { localDateTimeFromMinutes, minutesFromEpoch, localDateTimeSchema } from "../../src/schema/time.ts";

type ActivityInput = ScheduleInput["activities"][number];
type ProgressInput<Kind extends ActivityInput["kind"]> = NonNullable<Extract<ActivityInput, { kind: Kind }>["progress"]>;
type StartedInput = Extract<ProgressInput<"activity">, { status: "in-progress" }>;
type NotStartedInput = Extract<ProgressInput<"activity">, { status: "not-started" }>;
type CalendarInput = ScheduleInput["calendars"][number];

const DATA_DATE = "2027-03-01T08:00";
const HALF_HOURS_PER_DAY = 48;
export const MOST_ACTIVITIES = 10;

const dayShift = [{ start: "08:00", end: "12:00" }, { start: "13:00", end: "17:00" }];
const longShift = [{ start: "07:00", end: "17:00" }];
const nightShift = [{ start: "00:00", end: "04:00" }, { start: "20:00", end: "24:00" }];
const allDay = [{ start: "00:00", end: "24:00" }];

export const CALENDARS: CalendarInput[] = [
  {
    id: "5day",
    name: "Five days",
    hoursPerDay: 8,
    week: { mon: dayShift, tue: dayShift, wed: dayShift, thu: dayShift, fri: dayShift },
    exceptions: [{ date: "2027-03-05", kind: "holiday" }, { date: "2027-03-13", kind: "work", periods: [{ start: "08:00", end: "12:00" }] }],
  },
  { id: "6day", name: "Six days", hoursPerDay: 10, week: { mon: longShift, tue: longShift, wed: longShift, thu: longShift, fri: longShift, sat: longShift } },
  { id: "nights", name: "Nights", hoursPerDay: 8, week: { mon: nightShift, tue: nightShift, wed: nightShift, thu: nightShift } },
  { id: "24hour", name: "Round the clock", hoursPerDay: 24, week: { mon: allDay, tue: allDay, wed: allDay, thu: allDay, fri: allDay, sat: allDay, sun: allDay } },
];

const activityId = (n: number) => `A${n}`;
const calendarId = fc.constantFrom(...CALENDARS.map((calendar) => calendar.id));

const dateWithin = (firstDay: number, lastDay: number) =>
  fc
    .integer({ min: firstDay * HALF_HOURS_PER_DAY, max: lastDay * HALF_HOURS_PER_DAY })
    .map((halfHours) => localDateTimeFromMinutes(minutesFromEpoch(localDateTimeSchema.parse(DATA_DATE)) + halfHours * 30));

const duration = fc.oneof({ weight: 1, arbitrary: fc.constant(0) }, { weight: 6, arbitrary: fc.integer({ min: 1, max: 80 }).map((halfHours) => halfHours * 30) });
const lag = fc.oneof({ weight: 2, arbitrary: fc.constant(0) }, { weight: 1, arbitrary: fc.integer({ min: -48, max: 48 }).map((halfHours) => halfHours * 30) });

const actualDates = fc.tuple(dateWithin(-30, 2), dateWithin(-30, 2)).map(([one, other]) => (one < other ? { actualStart: one, actualFinish: other } : { actualStart: other, actualFinish: one }));

const constraint = fc.oneof(
  { weight: 6, arbitrary: fc.record({ kind: fc.constantFrom(...DATED_CONSTRAINT_KINDS), at: dateWithin(-10, 40) }) },
  { weight: 1, arbitrary: fc.constant({ kind: "as-late-as-possible" as const }) },
);

const calendar = fc.option(calendarId, { nil: undefined });
const sharedFields = { calendar, constraint: fc.option(constraint, { nil: undefined, freq: 2 }) };
const notStarted = fc.constant({ status: "not-started" as const });
const started = fc.record({ status: fc.constant("in-progress" as const), actualStart: dateWithin(-30, 2) });
const complete = actualDates.map((actuals) => ({ status: "complete" as const, ...actuals }));

const withRemaining = fc.record({ status: fc.constant("in-progress" as const), actualStart: dateWithin(-30, 2), remaining: duration });
const withExpectedFinish = fc.record({ status: fc.constant("in-progress" as const), actualStart: dateWithin(-30, 2), expectedFinish: dateWithin(-3, 25) });

function withoutAnIgnoredDate<Fields extends { constraint: { kind: string } | undefined; progress: object }>(fields: Fields): Fields {
  return fields.constraint?.kind === "as-late-as-possible" && "expectedFinish" in fields.progress ? { ...fields, constraint: undefined } : fields;
}

const notStartedWithExpectedFinish = fc.record({ status: fc.constant("not-started" as const), expectedFinish: dateWithin(-3, 40) });

type Unfinished = { toCome: fc.Arbitrary<NotStartedInput>; started: fc.Arbitrary<StartedInput> };

const activityWhere = ({ toCome, started }: Unfinished) =>
  fc
    .record({
      ...sharedFields,
      kind: fc.constant("activity" as const),
      duration,
      progress: fc.oneof({ weight: 4, arbitrary: toCome }, { weight: 2, arbitrary: started }, { weight: 1, arbitrary: complete }),
    })
    .map(withoutAnIgnoredDate);

const milestoneWhere = ({ toCome }: Unfinished) =>
  fc
    .record({
      ...sharedFields,
      kind: fc.constant("milestone" as const),
      edge: fc.constantFrom(...MILESTONE_EDGES),
      progress: fc.oneof({ weight: 5, arbitrary: toCome }, { weight: 1, arbitrary: fc.record({ status: fc.constant("complete" as const), at: dateWithin(-30, 2) }) }),
    })
    .map(withoutAnIgnoredDate);

const levelOfEffort = fc.record({ calendar, kind: fc.constant("level-of-effort" as const), progress: fc.oneof(notStarted, started, complete) });

const fieldsWhere = (unfinished: Unfinished, levelsOfEffort = 1) =>
  fc.oneof({ weight: 7, arbitrary: activityWhere(unfinished) }, { weight: 3, arbitrary: milestoneWhere(unfinished) }, { weight: levelsOfEffort, arbitrary: levelOfEffort });

const activityFields = fieldsWhere({ toCome: notStarted, started: withRemaining });
const activityFieldsWithManyLevelsOfEffort = fieldsWhere({ toCome: notStarted, started: withRemaining }, 7);
const activityFieldsWithExpectedFinishes = fieldsWhere({
  toCome: fc.oneof({ weight: 1, arbitrary: notStarted }, { weight: 1, arbitrary: notStartedWithExpectedFinish }),
  started: fc.oneof({ weight: 1, arbitrary: withRemaining }, { weight: 3, arbitrary: withExpectedFinish }),
});

const links = fc.array(fc.record({ activitiesBack: fc.integer({ min: 1, max: MOST_ACTIVITIES }), type: fc.constantFrom(...RELATIONSHIP_TYPES), lag }), { maxLength: 4 });
type Link = typeof links extends fc.Arbitrary<(infer Item)[]> ? Item : never;
type PredecessorAt = (activity: number, activitiesBack: number, count: number) => number | undefined;

function predecessorsOf(activity: number, count: number, among: readonly Link[], predecessorAt: PredecessorAt) {
  const predecessors = among.flatMap(({ activitiesBack, type, lag }) => {
    const predecessor = predecessorAt(activity, activitiesBack, count);
    return predecessor === undefined ? [] : [{ id: activityId(predecessor), type, lag }];
  });
  return [...new Map(predecessors.map((predecessor) => [`${predecessor.id} ${predecessor.type}`, predecessor])).values()];
}

const project = fc.record({
  name: fc.constant("Random"),
  id: fc.constant("RANDOM"),
  start: fc.constant("2027-01-04T08:00"),
  dataDate: fc.constant(DATA_DATE),
  calendar: calendarId,
  finishBy: fc.option(dateWithin(0, 60), { nil: undefined }),
  options: fc.record({
    outOfSequence: fc.constantFrom("progress-override" as const, "retained-logic" as const),
    lagCalendar: fc.constantFrom(...LAG_CALENDARS),
    totalFloat: fc.constantFrom(...TOTAL_FLOAT),
    openEndsCritical: fc.boolean(),
  }),
});

function scheduleFrom(input: ScheduleInput, read: typeof readSchedule): Schedule {
  const { schedule, diagnostics } = read(input);
  assert.deepEqual(diagnostics, []);
  assert.ok(schedule);
  return schedule;
}

function scheduleWhere(predecessorAt: PredecessorAt, { read = readSchedule, fields: activity = activityFields }: { read?: typeof readSchedule; fields?: typeof activityFields } = {}): fc.Arbitrary<Schedule> {
  const activities = fc
    .array(fc.record({ fields: activity, links }), { minLength: 1, maxLength: MOST_ACTIVITIES, size: "max" })
    .map((all) => all.map(({ fields, links }, n): ActivityInput => ({ ...fields, id: activityId(n), name: `Activity ${n}`, predecessors: predecessorsOf(n, all.length, links, predecessorAt) })));
  return fc.record({ project, calendars: fc.constant(CALENDARS), activities }).map((input) => scheduleFrom(input, read));
}

const earlierActivity: PredecessorAt = (activity, activitiesBack) => (activitiesBack > activity ? undefined : activity - activitiesBack);

export const randomSchedule = scheduleWhere(earlierActivity);

export const randomScheduleWithExpectedFinishes = scheduleWhere(earlierActivity, { fields: activityFieldsWithExpectedFinishes });

export const randomScheduleWithLevelsOfEffort = scheduleWhere(earlierActivity, { fields: activityFieldsWithManyLevelsOfEffort });

export const randomScheduleWithLoops = scheduleWhere((activity, activitiesBack, count) => {
  const predecessor = (activity + activitiesBack) % count;
  return predecessor === activity ? undefined : predecessor;
}, { read: readShape });

const inAnyOrder = <T>(items: readonly T[]) => fc.shuffledSubarray([...items], { minLength: items.length });

export const shuffled = (schedule: Schedule): fc.Arbitrary<Schedule> =>
  fc
    .tuple(inAnyOrder(schedule.calendars), inAnyOrder(schedule.activities), fc.tuple(...schedule.activities.map(({ predecessors }) => inAnyOrder(predecessors))))
    .map(([calendars, activities, predecessors]) => {
      const predecessorsOf = new Map(schedule.activities.map(({ id }, i) => [id, predecessors[i]!]));
      return { ...schedule, calendars, activities: activities.map((activity) => ({ ...activity, predecessors: predecessorsOf.get(activity.id)! })) };
    });
