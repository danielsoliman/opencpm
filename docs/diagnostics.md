---
title: "Diagnostics"
description: "Every code OpenCPM reports about a schedule: the errors, warnings and limitations, and what each one means."
---

Every message OpenCPM gives about a schedule carries one of these codes.

- An **error** stops the schedule, as a logic loop stops F9 in P6: nothing is calculated until it's fixed.
- A **warning**, such as an activity with no predecessors, is reported, and the schedule still calculates.
- A **limitation** is reported, and the schedule loads, but part of the calculation is left out until OpenCPM supports it.

Codes C0901 to C0916 are things OpenCPM doesn't do yet, some errors and some limitations. Each links to [Limitations](/limitations), which says what you see meanwhile.

| Code | Kind | What it means |
| -- | -- | -- |
| C0101 | error | Line doesn't start with `wbs` or an Activity ID |
| C0102 | error | No project file |
| C0103 | error | More than one project file |
| C0104 | error | A project, calendar or code file holds a second block |
| C0105 | error | Unknown property |
| C0106 | error | Property written twice |
| C0107 | error | Indent isn't 4 spaces |
| C0108 | error | Bad string |
| C0109 | error | Required line missing |
| C0110 | error | Property line with no header above |
| C0201 | error | Bad date |
| C0202 | error | Bad time |
| C0203 | error | Bad work time |
| C0204 | error | Bad or reserved identifier, or bad bare word |
| C0301 | error | Unknown calendar |
| C0302 | error | Bad option value |
| C0303 | warning | Data date before start |
| C0401 | error | Duplicate calendar ID |
| C0402 | error | Missing `hours-per-day` |
| C0403 | error | Periods reversed or overlapping |
| C0404 | error | Week has no work |
| C0405 | error | Exception date given twice |
| C0406 | error | Weekday on two lines |
| C0407 | error | `hours-per-day` out of range |
| C0408 | error | Bad weekday or range |
| C0501 | error | Duplicate Activity ID |
| C0502 | error | WBS name given twice |
| C0503 | error | WBS path never named |
| C0504 | error | WBS parent never named |
| C0505 | error | Milestone with a duration, or missing `start`/`finish` |
| C0506 | error | Constraint date missing, or given for `as-late-as-possible` |
| C0507 | error | Unknown activity calendar |
| C0508 | warning | Zero-duration activity |
| C0509 | error | WBS code contains `.` or the `wbs-separator` |
| C0510 | error | Code type twice on one line |
| C0511 | error | Unknown code type on an activity |
| C0512 | error | Unknown code value on an activity |
| C0513 | error | Code value longer than its code's `max-length` |
| C0514 | error | Code defined twice |
| C0515 | error | Value defined twice in one code |
| C0516 | error | Siblings mix `sort-order` and no `sort-order` |
| C0517 | error | Constraint on a level of effort |
| C0601 | error | Unknown predecessor |
| C0602 | error | Activity is its own predecessor |
| C0603 | error | Same predecessor and type twice |
| C0604 | error | Logic loop |
| C0605 | warning | No predecessors |
| C0606 | warning | No successors |
| C0607 | error | Missing or bad relationship type |
| C0608 | warning | Level of effort with no relationship to its start or finish |
| C0609 | warning | Level of effort linked to a level of effort |
| C0701 | error | Progress doesn't fit the type |
| C0702 | error | Actual finish before actual start |
| C0703 | warning | Actual date after the data date |
| C0704 | error | Expected finish where there can't be one |
| C0705 | warning | Expected finish isn't after the data date |
| C0706 | warning | Can't finish by the expected finish |
| C0707 | warning | Expected finish on an activity that hasn't started |
| C0708 | warning | Level of effort typed as started on a date that isn't used |
| C0801 | error | Data doesn't match the input schema |
| C0802 | error | P6 file can't be imported |
| C0803 | error | Calculated dates outside the years 0000 to 9999 |
| [C0901](/limitations) | error | Secondary constraints |
| [C0902](/limitations) | error | Mandatory constraints |
| [C0903](/limitations) | error | Activity notes |
| [C0904](/limitations) | error | Comments in `.cpm` files |
| [C0910](/limitations) | limitation | Checking level of effort dates against P6 |
| [C0911](/limitations) | limitation | As Late As Possible early dates |
| [C0912](/limitations) | limitation | Level of effort tied to As Late As Possible work |
| [C0913](/limitations) | limitation | Longest Path critical activities |
| [C0915](/limitations) | limitation | Actual Dates scheduling |
| [C0916](/limitations) | limitation | SS lag from the actual start |
| C1002 | warning | Ignored by P6 Professional |
| C1003 | warning | Written as a Project code |
| C1004 | warning | Holds a character P6 XML can't hold |
