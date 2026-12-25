import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { momentFrom, twentyFourHourCalendar, type Moment, type WorkCalendar } from "../src/compiler/calendar.ts";
import { calendarIdSchema } from "../src/schema/ids.ts";
import type { Calendar } from "../src/schema/schedule.ts";
import { clockMinutes, dateFromDayNumber, localDateTimeFromMinutes, localDateTimeSchema, weekday } from "../src/schema/time.ts";
import { calendarFor } from "../testkit/index.ts";
import { scheduleOf, withBasics } from "./helpers/project.ts";

const at = (text: string) => momentFrom(localDateTimeSchema.parse(text));
const shown = (moment: Moment) => localDateTimeFromMinutes(moment);

function scheduleWith(calendarText: string) {
  return scheduleOf(withBasics({ "calendars/test.cpm": calendarText }));
}

function engine(calendarText: string): WorkCalendar {
  return calendarFor(scheduleWith(calendarText), calendarIdSchema.parse("test"));
}

const EIGHT_HOURS = `calendar test "Straight"
    hours-per-day 8
    mon-fri 08:00-16:00
`;

const TWO_SHIFTS = `calendar test "Two shifts"
    hours-per-day 8
    mon-fri 08:00-12:00 13:00-17:00
`;

describe("AC 41: an 8h straight calendar", () => {
  const calendar = engine(EIGHT_HOURS);

  test("1d from Monday 08:00 finishes Monday 16:00", () => {
    assert.equal(shown(calendar.walk(at("2027-03-01T08:00"), 480)), "2027-03-01T16:00");
  });

  test("its FS successor starts Tuesday 08:00", () => {
    assert.equal(shown(calendar.nextStart(at("2027-03-01T16:00"))), "2027-03-02T08:00");
  });
});

describe("AC 42: two shifts, 08:00-12:00 and 13:00-17:00", () => {
  const calendar = engine(TWO_SHIFTS);

  test("4h from 08:00 finishes 12:00", () => {
    assert.equal(shown(calendar.walk(at("2027-03-01T08:00"), 240)), "2027-03-01T12:00");
  });

  test("5h from 08:00 finishes 14:00", () => {
    assert.equal(shown(calendar.walk(at("2027-03-01T08:00"), 300)), "2027-03-01T14:00");
  });

  test("an FS successor of the 4h activity starts 13:00", () => {
    assert.equal(shown(calendar.nextStart(at("2027-03-01T12:00"))), "2027-03-01T13:00");
  });
});

describe("AC 43: exceptions move a 5-day activity by one workday", () => {
  const FIVE_DAYS = 5 * 480;

  test("with no exception, Wednesday 08:00 plus 5d is Tuesday 16:00, and back", () => {
    const calendar = engine(EIGHT_HOURS);
    assert.equal(shown(calendar.walk(at("2027-03-03T08:00"), FIVE_DAYS)), "2027-03-09T16:00");
    assert.equal(shown(calendar.walk(at("2027-03-09T16:00"), -FIVE_DAYS)), "2027-03-03T08:00");
  });

  test("a holiday on Thursday finishes a day later, and starts a day earlier walking back", () => {
    const calendar = engine(`${EIGHT_HOURS}    holiday 2027-03-04\n`);
    assert.equal(shown(calendar.walk(at("2027-03-03T08:00"), FIVE_DAYS)), "2027-03-10T16:00");
    assert.equal(shown(calendar.walk(at("2027-03-09T16:00"), -FIVE_DAYS)), "2027-03-02T08:00");
  });

  test("a work day on Saturday finishes a day earlier, and starts a day later walking back", () => {
    const calendar = engine(`${EIGHT_HOURS}    work 2027-03-06 08:00-16:00\n`);
    assert.equal(shown(calendar.walk(at("2027-03-03T08:00"), FIVE_DAYS)), "2027-03-08T16:00");
    assert.equal(shown(calendar.walk(at("2027-03-09T16:00"), -FIVE_DAYS)), "2027-03-04T08:00");
  });
});

describe("walks", () => {
  const calendar = engine(TWO_SHIFTS);

  test("walking zero minutes stays put, even in non-work time", () => {
    assert.equal(shown(calendar.walk(at("2027-03-06T10:00"), 0)), "2027-03-06T10:00");
  });

  test("a walk forward from non-work time starts at the next period", () => {
    assert.equal(shown(calendar.walk(at("2027-03-06T10:00"), 60)), "2027-03-08T09:00");
  });

  test("a walk back from non-work time starts at the previous period's end", () => {
    assert.equal(shown(calendar.walk(at("2027-03-06T10:00"), -60)), "2027-03-05T16:00");
  });

  test("a walk that ends on a period's end stays there, forward", () => {
    assert.equal(shown(calendar.walk(at("2027-03-01T13:00"), 240)), "2027-03-01T17:00");
  });

  test("a walk that ends on a period's start stays there, back", () => {
    assert.equal(shown(calendar.walk(at("2027-03-01T17:00"), -240)), "2027-03-01T13:00");
  });

  test("work minutes between two moments count only work time, and are negative backwards", () => {
    assert.equal(calendar.workBetween(at("2027-03-05T16:00"), at("2027-03-08T09:00")), 120);
    assert.equal(calendar.workBetween(at("2027-03-08T09:00"), at("2027-03-05T16:00")), -120);
  });

  test("no work between two moments is zero both ways, never minus zero", () => {
    assert.equal(calendar.workBetween(at("2027-03-08T08:00"), at("2027-03-05T17:00")), 0);
    assert.equal(calendar.workBetween(at("2027-03-05T17:00"), at("2027-03-08T08:00")), 0);
  });
});

describe("the four snaps", () => {
  const calendar = engine(TWO_SHIFTS);
  const where = ["inside a period", "exactly at a period's start", "exactly at a period's end", "in non-work time"];
  const moments = ["2027-03-02T10:00", "2027-03-02T13:00", "2027-03-02T12:00", "2027-03-02T12:30"];

  const table = [
    { snap: "nextStart", place: calendar.nextStart, outcomes: ["2027-03-02T10:00", "2027-03-02T13:00", "2027-03-02T13:00", "2027-03-02T13:00"] },
    { snap: "nextFinish", place: calendar.nextFinish, outcomes: ["2027-03-02T10:00", "2027-03-02T13:00", "2027-03-02T12:00", "2027-03-02T13:00"] },
    { snap: "prevFinish", place: calendar.prevFinish, outcomes: ["2027-03-02T10:00", "2027-03-02T12:00", "2027-03-02T12:00", "2027-03-02T12:00"] },
    { snap: "prevStart", place: calendar.prevStart, outcomes: ["2027-03-02T10:00", "2027-03-02T13:00", "2027-03-02T12:00", "2027-03-02T12:00"] },
  ];

  for (const { snap, place, outcomes } of table) {
    moments.forEach((moment, i) => {
      test(`${snap}, ${where[i]}`, () => assert.equal(shown(place(at(moment))), outcomes[i]));
    });
  }

  test("across days: a day's last end snaps forward to the next workday's first start", () => {
    assert.equal(shown(calendar.nextStart(at("2027-03-05T17:00"))), "2027-03-08T08:00");
    assert.equal(shown(calendar.prevFinish(at("2027-03-08T08:00"))), "2027-03-05T17:00");
  });

  test("across a weekend: Saturday snaps to Monday's start or Friday's end", () => {
    assert.equal(shown(calendar.nextFinish(at("2027-03-06T10:00"))), "2027-03-08T08:00");
    assert.equal(shown(calendar.prevStart(at("2027-03-06T10:00"))), "2027-03-05T17:00");
  });
});

describe("which snap each date takes, at the four kinds of moment", () => {
  const calendar = engine(EIGHT_HOURS);
  const inside = "2027-03-02T10:00";
  const start = "2027-03-02T08:00";
  const end = "2027-03-02T16:00";
  const off = "2027-03-02T20:00";
  const nextMorning = "2027-03-03T08:00";
  const dayBeforeEnd = "2027-03-01T16:00";

  const rows = [
    { date: "start of an activity with a duration", forward: calendar.nextStart, backward: calendar.prevStart, early: [inside, start, nextMorning, nextMorning], late: [inside, start, end, end] },
    { date: "finish of an activity with a duration", forward: calendar.nextFinish, backward: calendar.prevFinish, early: [inside, start, end, nextMorning], late: [inside, dayBeforeEnd, end, end] },
    { date: "start milestone", forward: calendar.nextStart, backward: calendar.prevStart, early: [inside, start, nextMorning, nextMorning], late: [inside, start, end, end] },
    { date: "zero-duration or zero-remaining activity", forward: calendar.nextStart, backward: calendar.prevFinish, early: [inside, start, nextMorning, nextMorning], late: [inside, dayBeforeEnd, end, end] },
    { date: "finish milestone", forward: calendar.nextFinish, backward: calendar.prevFinish, early: [inside, start, end, nextMorning], late: [inside, dayBeforeEnd, end, end] },
  ];

  for (const row of rows) {
    test(row.date, () => {
      const placed = [inside, start, end, off].map((moment) => [shown(row.forward(at(moment))), shown(row.backward(at(moment)))]);
      assert.deepEqual(placed, row.early.map((early, i) => [early, row.late[i]]));
    });
  }
});

describe("a period ending at 24:00 runs straight into one starting at 00:00", () => {
  const calendar = engine(`calendar test "Night"
    hours-per-day 8
    mon-fri 08:00-16:00
    sat 20:00-24:00
    sun 00:00-04:00
`);
  const midnight = at("2027-03-07T00:00");

  test("every snap leaves the midnight between them alone", () => {
    for (const snap of [calendar.nextStart, calendar.nextFinish, calendar.prevFinish, calendar.prevStart]) {
      assert.equal(shown(snap(midnight)), "2027-03-07T00:00");
    }
  });

  test("a walk crosses midnight without a gap", () => {
    assert.equal(shown(calendar.walk(at("2027-03-06T22:00"), 240)), "2027-03-07T02:00");
    assert.equal(shown(calendar.walk(at("2027-03-07T02:00"), -240)), "2027-03-06T22:00");
  });
});

describe("a period ending at 24:00 with no work after it", () => {
  const calendar = engine(`calendar test "Saturday night"
    hours-per-day 8
    mon-fri 08:00-16:00
    sat 20:00-24:00
`);
  const midnight = at("2027-03-07T00:00");

  test("midnight is that period's end: only nextStart moves", () => {
    assert.equal(shown(calendar.nextFinish(midnight)), "2027-03-07T00:00");
    assert.equal(shown(calendar.prevStart(midnight)), "2027-03-07T00:00");
    assert.equal(shown(calendar.prevFinish(midnight)), "2027-03-07T00:00");
    assert.equal(shown(calendar.nextStart(midnight)), "2027-03-08T08:00");
  });
});

describe("the 24-hour calendar", () => {
  const calendar = twentyFourHourCalendar();

  test("every minute is work time", () => {
    assert.equal(shown(calendar.walk(at("2027-03-06T10:00"), 3 * 1440 + 30)), "2027-03-09T10:30");
    assert.equal(shown(calendar.walk(at("2027-03-06T10:00"), -90)), "2027-03-06T08:30");
    assert.equal(calendar.workBetween(at("2027-03-06T10:00"), at("2027-03-08T10:00")), 2880);
  });

  test("no snap moves a moment", () => {
    for (const moment of ["2027-03-06T00:00", "2027-03-06T13:17"]) {
      for (const snap of [calendar.nextStart, calendar.nextFinish, calendar.prevFinish, calendar.prevStart]) {
        assert.equal(shown(snap(at(moment))), moment);
      }
    }
  });
});

const MIXED = `calendar test "Mixed"
    hours-per-day 8
    mon-thu 07:00-11:30 12:00-16:00
    fri 06:00-12:00
    sat 20:00-24:00
    sun 00:00-04:00
    holiday 2027-05-31
    holiday 2027-07-05
    holiday 2027-12-24
    holiday 2027-12-27
    holiday 2027-12-28
    holiday 2027-12-29
    holiday 2027-12-30
    holiday 2027-12-31
    holiday 2028-01-03
    work 2027-07-10 08:00-12:00
    work 2027-11-28 10:00-11:00
`;

function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function minuteByMinute(calendar: Calendar) {
  const exceptions = new Map(calendar.exceptions.map((e) => [e.date, e.kind === "work" ? e.periods : []]));
  return (minute: number) => {
    const date = dateFromDayNumber(Math.floor(minute / 1440));
    const clock = minute - Math.floor(minute / 1440) * 1440;
    const periods = exceptions.get(date) ?? calendar.week[weekday(date)];
    return periods.some((p) => clockMinutes(p.start) <= clock && clock < clockMinutes(p.end));
  };
}

describe("AC 45: random moments on a calendar with holidays, work days and a shift across midnight", () => {
  const schedule = scheduleWith(MIXED);
  const id = calendarIdSchema.parse("test");
  const calendar = calendarFor(schedule, id);
  const definition = schedule.calendars.find((c) => c.id === id);
  assert.ok(definition);
  const isWork = minuteByMinute(definition);
  const random = seeded(45);
  const from = at("2027-01-01T00:00");
  const span = at("2028-12-31T00:00") - from;
  const randomMoment = () => (from + Math.floor(random() * span)) as Moment;

  function randomWhere(keep: (t: Moment) => boolean): Moment[] {
    const found: Moment[] = [];
    while (found.length < 1000) {
      const t = randomMoment();
      if (keep(t)) found.push(t);
    }
    return found;
  }

  test("walking forward then back by the same work minutes returns to where it started", () => {
    for (const t of randomWhere((t) => calendar.nextStart(t) === t)) {
      const minutes = 1 + Math.floor(random() * 180_000);
      const there = calendar.walk(t, minutes);
      assert.equal(shown(calendar.walk(there, -minutes)), shown(t), `${minutes} minutes from ${shown(t)}`);
      assert.equal(calendar.workBetween(t, there), minutes);
    }
  });

  test("nextStart and prevFinish of non-work moments give the next period's start and the previous period's end", () => {
    for (const t of randomWhere((t) => !isWork(t))) {
      let next = t;
      while (!isWork(next)) next++;
      let previous = t;
      while (!isWork(previous - 1)) previous--;
      assert.equal(shown(calendar.nextStart(t)), shown(next as Moment));
      assert.equal(shown(calendar.prevFinish(t)), shown(previous as Moment));
    }
  });

  test("the work between two moments agrees with counting it minute by minute, and is the same number negative when counted backwards", () => {
    for (let i = 0; i < 200; i++) {
      const start = randomMoment();
      const finish = (start + Math.floor(random() * (i % 2 === 0 ? 1440 : 60 * 1440))) as Moment;
      let work = 0;
      for (let minute = start as number; minute < finish; minute++) if (isWork(minute)) work++;
      assert.equal(calendar.workBetween(start, finish), work, `${shown(start)} to ${shown(finish)}`);
      assert.equal(calendar.workBetween(finish, start), 0 - work, `${shown(finish)} back to ${shown(start)}`);
    }
  });

  test("walks agree with counting work minute by minute", () => {
    for (let i = 0; i < 200; i++) {
      const t = randomMoment();
      const minutes = 1 + Math.floor(random() * 5_000);
      let forward = t as number;
      for (let left = minutes; left > 0; forward++) if (isWork(forward)) left--;
      let back = t as number;
      for (let left = minutes; left > 0; back--) if (isWork(back - 1)) left--;
      assert.equal(shown(calendar.walk(t, minutes)), shown(forward as Moment), `${minutes} forward from ${shown(t)}`);
      assert.equal(shown(calendar.walk(t, -minutes)), shown(back as Moment), `${minutes} back from ${shown(t)}`);
    }
  });
});
