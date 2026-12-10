---
name: batten
description: Author, edit, or review batten (.batten) CPM schedule text. Use whenever writing or modifying .batten files, building a construction schedule in batten, or turning a schedule request into batten source.
---

# Writing batten schedules

batten is a typed, declarative language for CPM schedules: human-readable text that compiles to early and late dates, float and the critical path, and round-trips with Primavera P6 (XER and P6 XML). Schedule files use the `.batten` extension. The format is data, never a program.

## The one rule

You write only `.batten` text. The compiler does the CPM math. Never work out a date, float or duration yourself, and never write computed dates into the text.

## A project is a set of files

Every `.batten` file under the project folder belongs to the project, and they compile as one schedule. Folders and file names carry no meaning: organize them however reads best. Each file is one of three kinds, told apart by its first word.

**The project file:** exactly one, holding only the project block.

```batten
project "Clinic Addition"
    start 2027-01-04
    data-date 2027-01-04
    calendar 5day
```

**Calendar files:** one calendar each, nothing else.

```batten
calendar 5day "Standard 5-Day"
    workweek mon tue wed thu fri
    holiday 2027-05-31 "Memorial Day"
    holiday 2027-07-05 "Independence Day (observed)"
```

**Activity files:** `wbs` lines and activities. A `wbs` line puts the activities after it into that WBS. A WBS name is given once in the whole project; other files write the code alone to add activities to it. `CODE.SUB` nests.

```batten
M1000 "Notice to Proceed" milestone start

wbs SITE "Sitework"

A2000 "Mobilize and Set Up Jobsite" 5d
    predecessors M1000 FS

A2010 "Clear and Grade Building Pad" 10d
    predecessors A2000 FS
    constraint start-on-or-after 2027-02-01
    note "Site permit expected February 1, 2027"

wbs SITE.UTIL "Site Utilities"

A2100 "Install Underground Utilities" 15d
    predecessors A2010 SS+5d
```

## Activities

| Type | Written as | Notes |
|---|---|---|
| Activity | `A2000 "Name" 5d` | The default. P6's Task Dependent. |
| Milestone | `M1000 "Name" milestone start` or `milestone finish` | Start or finish is required. No duration. |
| Level of effort | `L0100 "Name" level-of-effort` | Dates come from its links; it has no duration and drives nothing. |

Indented property lines, each at most once per activity:

- `predecessors A1050 FS, A1040 SS+2d, A1030 FF-1d`: the type is always written; lags are work time with no spaces.
- `constraint <kind> <date>` and `secondary-constraint <kind> <date>`. Kinds: `start-on`, `start-on-or-before`, `start-on-or-after`, `finish-on`, `finish-on-or-before`, `finish-on-or-after`, `mandatory-start`, `mandatory-finish`, `as-late-as-possible` (no date).
- `calendar <id>` when the activity doesn't use the project's calendar.
- `progress started <date> remaining <N>d` or `progress complete <started> <finished>`.
- `codes phase="Phase 1" area=East`
- `note "..."`

Durations and lags are work time in days, hours or minutes (`5d`, `4h`, `30m`). A zero duration is not a milestone: write `milestone start` or `milestone finish`.

## Writing a good schedule

- Every activity needs a predecessor that drives its start (FS or SS) and a successor driven by its finish (FS or FF). Only the first and last milestones are exempt.
- Prefer FS. Use SS or FF with a lag for real overlap. Avoid negative lags.
- Use constraints only for real outside dates (a permit, an owner date, a delivery the user gave you), always with a `note` saying where the date came from. Never use a constraint to force logic that should be a relationship. Mandatory constraints override logic and can produce negative float; use them only when asked.
- Model long-lead items as chains: submit, review, fabricate and deliver, with the delivery driving the installation. Put the lead time in the fabrication duration, never in a lag.
- Names are short verb-object phrases in title case ("Erect Structural Steel"). Milestones are named for the event ("Building Dry-In").
- When editing, change only what was asked. Keep every Activity ID; never renumber or reuse one.
