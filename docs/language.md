---
title: "Writing OpenCPM schedules"
description: "The language reference for .cpm files: the project, calendars, WBS, activities, relationships, constraints and progress."
---

OpenCPM is a typed, declarative language for CPM schedules: human-readable text that compiles to early and late dates, float and the critical path, and reads and writes Primavera P6 XML. Schedule files use the `.cpm` extension. The format is data, never a program.

## The one rule

You write only `.cpm` text. The compiler does the CPM math. Never work out a date, float or duration yourself, and never write computed dates into the text.

## A project is a set of files

Every `.cpm` file under the project folder belongs to the project, and they compile as one schedule. Folders and file names carry no meaning: organize them however reads best. Each file is one of four kinds, told apart by its first word.

Header lines start at the left margin. The lines under a header are indented exactly 4 spaces. Blank lines are fine anywhere. Names are always in double quotes; inside them write `\"`, `\\`, `\n` or `\t`. Every length limit below counts an emoji as two characters, as P6 does. There are no comments: a `#` outside quotes is an error.

### The project file

Exactly one, holding only the project block.

```cpm
project "Clinic Addition"
    id CLINIC
    start 2027-01-04
    data-date 2027-03-01
    calendar 5day
    out-of-sequence progress-override
```

The project name is at most 100 characters, P6's limit. `id`, `start`, `data-date`, `calendar` and `out-of-sequence` are required. The rest are optional; leave a line out to take its default.

| Line | Values | Default |
|---|---|---|
| `id` | the project ID, P6's Project ID: one bare word, or in quotes; 1 to 40 characters | required |
| `start` | the planned start date | required |
| `data-date` | the data date | required |
| `calendar` | the project calendar's ID | required |
| `out-of-sequence` | `progress-override`, `retained-logic`, `actual-dates` | required |
| `finish-by` | a date: P6's Must Finish By | none |
| `lag-calendar` | `predecessor`, `successor`, `24-hour`, `project-default` | `successor` |
| `ss-lag-from` | `early-start`, `actual-start` | `early-start` |
| `total-float` | `start`, `finish`, `smallest` | `finish` |
| `critical` | `float-at-most 10d`, `longest-path` | `float-at-most 0d` |
| `open-ends-critical` | `yes`, `no` | `no` |
| `wbs-separator` | one character, like `-`; used only when writing P6 WBS codes back out | `.` |

### Calendar files

One calendar each, nothing else.

```cpm
calendar 5day "Standard 5-Day"
    scope global
    hours-per-day 8
    mon-fri 07:00-11:00 12:00-16:00
    holiday 2027-05-31 "Memorial Day"
    holiday 2027-07-05 "Independence Day (observed)"
```

```cpm
calendar 6day "Six-Day Sitework"
    hours-per-day 10
    mon-sat 07:00-12:00 12:30-17:30
    work 2027-03-07 07:00-15:00 "Weekend pour"
```

- The calendar name is at most 255 characters, P6's limit.
- `scope global` marks a Global calendar, one P6 shares across projects. Leave it out for a project calendar.
- `hours-per-day` is required: from 1 to 24, in steps of 0.5. It's how many hours a `d` means for every activity on this calendar.
- A work-hours line names a day (`mon`), a range (`mon-fri`) or a list (`mon,wed,fri`), then the work periods, `HH:MM-HH:MM`, in order and not overlapping. P6 calendars work in half hours, so every period starts and ends on `:00` or `:30`. `24:00` can end a period. Each day appears on one line at most; a day not listed has no work.
- `holiday <date> "name"` makes a day non-work. `work <date> <periods> "name"` replaces that day's hours. The name is optional. One exception line per date.

### Code files

One activity code each, nothing else: P6's activity code type and its values.

```cpm
code Phase
    value Site "Sitework" sort-order 10
```

```cpm
code Area
    value "North Lot" "North parking lot" sort-order 10
```

- The name is P6's code type name, at most 40 characters. One that isn't letters, digits, `_` and `-` goes in quotes: `code "Work Area"`.
- `scope global`, `scope eps` or `scope project`: P6's scope. Leave it out for a project code. On import, P6 matches a Global code to one it already holds by name and adds the values it lacks. Primavera Cloud keeps its own description for a value it already holds, so change that one in P6.
- `max-length <n>`: P6's max code length, from 1 to 60. Leave it out for no limit.
- `secure yes`: P6's secure code flag. Leave it out for no.
- `sort-order <n>`: the code's place among the codes, P6's Sort Order.
- `value <value> "description" sort-order <n> color <hex>`, one line per value. The value is 1 to 60 characters, quoted like a name when it isn't a bare word. The description (at most 120 characters), `sort-order` and `color` are optional. A color is six hex digits with no `#`: `color 9999FF`.
- Codes show by sort-order, or by name when none has one. Values show by sort-order, or in the order written when none has one. Siblings all have a sort-order or none do (C0516): a schedule imported from P6 numbers every value, so a value you add to an imported code needs a `sort-order` too.

### Activity files

`wbs` lines and activities, as many files as you like.

```cpm
M1000 "Notice to Proceed" milestone start
    progress complete 2027-01-04

L0100 "Project Management" level-of-effort
    preds M1000 SS

wbs SITE "Sitework"

A2000 "Mobilize and Set Up Jobsite" 5d
    preds M1000 FS
    progress complete 2027-01-05 2027-01-11

A2010 "Clear and Grade Building Pad" 10d
    preds A2000 FS
    constraint start-on-or-after 2027-02-01
    calendar 6day
    codes Phase=Site Area="North Lot"

wbs SITE.UTIL "Site Utilities" sort-order 10

A2100 "Install Underground Utilities" 15d
    preds A2010 SS+5d
    progress started 2027-02-22 remaining 6d

wbs "BLDG A" "Building A"
wbs "BLDG A".FDN "Foundations"

A3000 "Excavate Footings" 4d
    preds A2010 FS

A3010 "Form, Reinforce and Pour Footings" 1d4h
    preds A3000 FS, A2100 FF+2d

M9000 "Foundations Complete" milestone finish
    preds A3010 FS, L0100 FF
```

## WBS

- `wbs <path> "name"` puts the activities after it, in that file, into that WBS node. Activities before the first `wbs` line in a file sit at the project's root.
- A path is codes joined by `.`: `SITE.UTIL` is `UTIL` under `SITE`. A code that isn't letters, digits, `_` and `-` goes in quotes: `"BLDG A".FDN`. A code can't contain `.`, can't be `node_modules`, and is at most 40 characters.
- A WBS name is at most 100 characters. Name each node exactly once in the whole project, parents included. Other lines, in any file, write the path alone to add activities to it: `wbs SITE.UTIL`.
- `sort-order <n>` after the name sets the node's place among its siblings, P6's Sort Order: a whole number, on the line that names the node and nowhere else.
- Siblings show by sort-order, and by code when two share one. Siblings with no sort-order show by code, with numbers in a code compared as numbers (`1`, `2`, `10`) and capitals before lower case.
- Siblings all have a sort-order or none do (C0516). A schedule imported from P6 gives every node one, so a node you add under an imported parent needs one too: pick a number between its neighbors'.

## Activities

The header is `<id> "<name>" <type>`. Activity IDs use letters, digits, `.`, `_` and `-`, start with a letter or digit, and are at most 40 characters. `project`, `calendar`, `code` and `wbs` are reserved. The name is at most 120 characters, P6's limit.

| Type | Written as | Notes |
|---|---|---|
| Activity | `A2000 "Name" 5d` | P6's Task Dependent. The duration is work time. |
| Milestone | `M1000 "Name" milestone start` or `milestone finish` | Start or finish is required. No duration. |
| Level of effort | `L0100 "Name" level-of-effort` | No duration and no constraint. See Level of effort, below. |

A zero duration is not a milestone: write `milestone start` or `milestone finish`.

Property lines, each at most once per activity, in this order:

- `preds A1050 FS, A1040 SS+2d, A1030 FF-4h`: the predecessors. The type (`FS`, `SS`, `FF`, `SF`) is always written; a lag follows it with its sign and no spaces.
- `constraint <kind> <date>`. Kinds: `start-on`, `start-on-or-before`, `start-on-or-after`, `finish-on`, `finish-on-or-before`, `finish-on-or-after`, and `as-late-as-possible` with no date. A level of effort can't have one (C0517): its dates come from its relationships.
- `calendar <id>` when the activity doesn't use the project's calendar.
- `progress`, once the activity has started: its actual dates, and its remaining duration or expected finish. See Progress, below.
- `expected-finish <date>`, on a milestone that isn't complete or an activity that hasn't started. See Expected finish, below.
- `codes Phase=Site Area="North Lot"`: activity codes as type=value, quoting anything that isn't letters, digits, `_` and `-`. Each code and value must be declared in a code file: an undeclared code gives C0511, an undeclared value C0512.

Not in OpenCPM yet, and an error if written: activity notes, secondary constraints, the two mandatory constraint kinds, percent complete, and comments.

### Progress

A `progress` line records what has happened by the data date. An activity that hasn't started has none.

```cpm
M2010 "Building Permit Issued" milestone finish
    preds M1000 FS
    progress complete 2027-01-08

A2020 "Install Erosion Control" 5d
    preds M2010 FS
    progress complete 2027-01-11 2027-01-15

A2030 "Excavate Detention Pond" 20d
    preds A2020 FS
    progress started 2027-02-08 remaining 9d

A2040 "Install Pond Outlet" 3d
    preds A2030 FS
```

The permit and the erosion control are complete, the pond is in progress with 9 days left, and the outlet hasn't started.

| Type | In progress | Complete |
|---|---|---|
| Activity | `progress started <date> remaining 6d` or `progress started <date> expected-finish <date>` | `progress complete <start> <finish>` |
| Milestone | not allowed | `progress complete <date>` |
| Level of effort | `progress started <date>` | `progress complete <start> <finish>` |

- The dates are the actual start and the actual finish.
- `remaining` is the remaining duration, the work left as of the data date. The duration on the activity's first line stays the planned duration: don't shorten it as work gets done.
- To update a schedule, move `data-date` in the project file, then write progress up to that date. An actual date after the data date gives the warning C0703.

### Expected finish

When the field gives you a finish date for an activity in progress, write `expected-finish <date>` on its `progress` line, in place of `remaining`. It's P6's Expected Finish. A milestone can have one on a line of its own.

```cpm
A2050 "Install Storm Drain" 10d
    preds A2020 FS
    progress started 2027-02-22 expected-finish 2027-03-05

M2060 "Storm Drain Complete" milestone finish
    preds A2050 FS
    expected-finish 2027-03-09
```

- OpenCPM works out the remaining duration: the work time from the activity's early start to the date, on its calendar, before any FF or SF moves it later. When the data date moves, the remaining duration changes and the date stays.
- Use it for the date the field expects to finish, never for a date the project has to meet, such as an owner's or a permit's. An expected finish changes the duration to fit the date, so it can't show that the work won't fit. A `finish-on-or-before` constraint leaves the duration alone and shows a miss as negative float.
- A milestone moves to its date when its logic would let it happen earlier. A date earlier than its logic doesn't move it.
- A date on a weekend or a holiday finishes the activity on the workday before.
- Write `remaining` or `expected-finish`, never both. An activity or milestone that's `as-late-as-possible` can't have an expected finish, because P6 ignores it there. A level of effort can't have one either.
- When an activity in progress has an FS predecessor that isn't complete, `out-of-sequence` decides what a slip does. Under `retained-logic` its remaining work waits for the predecessor. If that delays its start, it gets shorter and still finishes on its date, or has 0 days remaining if it can't start until after the date. Under `progress-override` it ignores the predecessor and keeps its days.
- An FF or SF doesn't shorten an activity: when one needs a later finish, the activity finishes late.
- A `finish-on` or `finish-on-or-after` constraint doesn't move the early dates of an activity or milestone that has an expected finish, but `finish-on` still limits its late finish. A `start-on` or `start-on-or-after` constraint still moves a milestone, and holds the start of an activity that hasn't started.
- When the activity finishes, replace the date with `progress complete <start> <finish>`, or `progress complete <date>` on a milestone.
- To go back to a duration, replace the date on the `progress` line with `remaining` and the remaining duration `opencpm check` lists, unless it's 0.
- C0706 is a warning that logic or a start constraint holds the activity past its date. If an FS, an SS or a start constraint holds its start until after the date, it has 0 days remaining, so work that hasn't been done takes no time. If an FF or SF holds its finish, it keeps its remaining duration and finishes late. Tell the user which activity and how many days it has left, and ask whether the date or the logic is wrong. Don't change either one to clear the warning.
- C0705 is a red warning, printed above everything else: the date isn't after the data date, and the activity isn't complete. It has 0 days remaining, so unfinished work looks finished. A check that shows C0705 isn't finished, even though it exits 0. Ask the scheduler for a new date, or whether the activity is complete. Never make up a date, and never write in a remaining duration of 0.

An activity that hasn't started can have an expected finish too, because P6 files do. Don't add one unless the user asks for it. If the field gives you a finish date for work that hasn't started, ask when it will start and how long it will take, then update its duration or its logic. It goes on a line of its own:

```cpm
A2070 "Backfill Storm Drain" 5d
    preds A2050 FS
    expected-finish 2027-03-16
```

- The date sets the duration, and the one on the first line isn't used while the date is there. The backfill above is 7 days, not 5. The results show 7 as its planned duration too.
- When an FS or SS predecessor delays its start, the activity gets shorter instead of finishing later, whatever `out-of-sequence` is. Its FS successors don't show the delay until it can't start before its date.
- C0707 warns about each one. Tell the user, and recommend a duration instead. Don't delete the date to clear the warning unless they agree. Deleting the line brings back the duration on the first line.
- When the activity starts, move its date onto the `progress` line. A date left on its own line is then an error, C0704.

### Level of effort

A level of effort runs alongside other work, such as a tower crane or supervision. Its dates come from the activities it's linked to, so it stretches when they move, with no edit to its own lines.

```cpm
L2000 "Storm Drain Supervision" level-of-effort
    preds A2050 SS, A2070 FF
```

It starts when the storm drain starts and finishes when the backfill finishes. The type of each relationship says which end it sets:

| Where the relationship is written | Sets its start | Sets its finish |
|---|---|---|
| On the level of effort's `preds` line | FS, SS | FF, SF |
| On another activity's `preds` line, naming the level of effort | SS, SF | FS, FF |

- Its start is the earliest date the relationships to its start give, and its finish is the latest date the relationships to its finish give, lags included.
- Give every level of effort a relationship to its start and one to its finish. With none to its start, it starts on the data date and moves with it. With none to its finish, it finishes when it starts. C0608 warns about each.
- It needs no `progress` line: the work it's linked to decides whether it has started or is complete.
- Its relationships beat a typed start. `progress started <date>` counts only when no relationship sets its start, and C0708 warns when the date isn't used. `progress complete` does keep its typed dates.
- It never drives another activity, never moves the project finish and is never critical. So an activity linked only to a level of effort still needs logic of its own, and no warning says so.
- Don't link one to another level of effort. P6 can change their dates from one F9 to the next, and C0609 warns about it. Link each one to the work.
- One that needs the early dates of `as-late-as-possible` work gets no dates yet (C0912).

## Work time and dates

- Work time is whole days, hours and minutes, in that order: `5d`, `4h`, `30m`, `1d4h30m`, `0d`. Never a decimal: write `2d4h`, not `2.5d`.
- A day is the calendar's `hours-per-day`. A duration and a remaining duration use the activity's calendar. A lag uses the predecessor's calendar.
- Dates are `YYYY-MM-DD`, with an optional time after a space: `2027-02-08 12:00`. Leave the time out unless it matters:
  - `start` and `data-date` mean 00:00.
  - A start (an actual start, a `start-*` constraint) means the start of that day's first work period.
  - A finish (an actual finish, an `expected-finish`, a `finish-*` constraint, `finish-by`) means the end of that day's last work period. An `expected-finish` on a `milestone start` means the start of its first one.

## Writing a good schedule

- Every activity needs a predecessor that drives its start (FS or SS) and a successor driven by its finish (FS or FF). Only the first and last milestones are exempt.
- Every level of effort needs a relationship to its start and one to its finish. See Level of effort, above.
- Prefer FS. Use SS or FF with a lag for real overlap. Avoid negative lags.
- Use constraints only for real outside dates (a permit, an owner date, a delivery the user gave you), and tell the user where each date came from. Never use a constraint to force logic that should be a relationship.
- Model long-lead items as chains: submit, review, fabricate and deliver, with the delivery driving the installation. Put the lead time in the fabrication duration, never in a lag.
- Names are short verb-object phrases in title case ("Erect Structural Steel"). Milestones are named for the event ("Building Dry-In").
- When editing, change only what was asked. Keep every Activity ID; never renumber or reuse one.

## When you finish writing

Run `opencpm check <folder>` on the project folder (`npx opencpm check <folder>` if the command isn't installed). If it fails, fix the errors it prints and run it again. Don't say you're done until it passes, which means it exits 0; warnings, such as open ends, don't fail it. One warning does mean you aren't done, though: C0705, an expected finish that isn't after the data date. See Expected finish, above.

If you can't run it, or it fails on something other than the schedule, such as a file it can't read, tell the user the schedule isn't checked and why.
