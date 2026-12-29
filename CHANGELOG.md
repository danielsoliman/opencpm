# Changelog

What changed in the public API of `opencpm`, newest first. A test checks every line under Added, Changed and Removed against the API itself. Notes cover behavior and aren't checked.

## Unreleased

### Added

- `ConstraintLeftOut`
- `diagnosticCodes.C0517`
- `diagnosticCodes.C0707`
- `P6Read.constraintsLeftOut`
- `Diagnostic.code` value `"C0517"`
- `Diagnostic.code` value `"C0707"`
- `StartSetBy`
- `FinishSetBy`
- `ActivityResult.status`
- `diagnosticCodes.C0912`
- `ActivityResult.startSetBy`
- `ActivityResult.finishSetBy`
- `Diagnostic.code` value `"C0912"`
- `ActivityResult.result` value `"level-of-effort"`
- `diagnosticCodes.C0910.summary` value `"Checking level of effort dates against P6"`
- `diagnosticCodes.C0910.whatYouSee` value ``"`compareWithP6` doesn't compare a level of effort with P6 (`not-compared`). Its dates are calculated."``
- `diagnosticCodes.C0608`
- `diagnosticCodes.C0609`
- `diagnosticCodes.C0708`
- `Diagnostic.code` value `"C0608"`
- `Diagnostic.code` value `"C0609"`
- `Diagnostic.code` value `"C0708"`

### Changed

- `ActivityResult.durations`: `object | undefined` → `object`

### Removed

- `diagnosticCodes.C0910.summary` value `"Level of effort dates"`
- `diagnosticCodes.C0910.whatYouSee` value ``"The activity gets no dates (`not-calculated`), and its relationships are ignored."``

### Notes

- A constraint on a level of effort is now an error, because its dates come from its relationships. `parseProject` and `opencpm check` give C0517, and `readSchedule` gives C0801. A schedule that has one doesn't load until the constraint is removed.
- `importP6Xml` and `opencpm import p6-xml` leave out a constraint on a level of effort and list it, in `constraintsLeftOut` and under "Changed on the way in". A secondary or mandatory constraint on a level of effort no longer stops the import.
- `calculate` and `opencpm check` give a new warning, C0707, on each activity that hasn't started and has an Expected Finish. The date sets its duration, so when an FS or SS predecessor delays its start, it gets shorter instead of finishing later. No date changes.
- `calculate` and `opencpm schedule` now give a level of effort its dates, as P6 does. They come from the activities it's linked to: from the earliest start the relationships to its start give, to the latest finish the relationships to its finish give. Its result is `level-of-effort`, with a `status`, early and late dates, total float, Remaining, Actual and At Completion durations, and what sets each end. An open one was `not-calculated` before.
- A complete level of effort's result was `complete`, with no `durations`. It's now `level-of-effort` with the status `complete`, and it has durations. Every `complete` result has `durations` too.
- No other activity's dates, float or critical flag change, and neither does the project finish. A WBS node's dates now count the levels of effort in it.
- Three new warnings on a level of effort. C0608: it has no relationship to its start or its finish. C0609: it's linked to another level of effort, where P6 can change the dates from one F9 to the next. C0708: its typed start isn't the one used, because its relationships decide. C0605 and C0606 aren't given on a level of effort any more.
- A level of effort that needs the early dates of an As Late As Possible activity gets no dates yet, with C0912. Neither does an open one linked to it.
- `compareWithP6` still leaves every level of effort out, as `not-compared`.

## 0.8.1

No change to the public API.

### Notes

- `exportP6Xml` and `opencpm export p6-xml` write a weekly day off with `<WorkTime xsi:nil="true"/>`, as P6 Professional does, so an exported file passes P6's XML schema. The work time was left out before. Days off, dates and float don't change.

## 0.8.0

### Added

- `ActivityResult.durations`
- `Durations`
- `StoredDurations`
- `P6Activity.durations`
- `P6Difference.duration`
- `compareWithP6(0:read).activities<1>.durations`
- `Activity.progress.expectedFinish`
- `diagnosticCodes.C0704`
- `Diagnostic.code` value `"C0704"`
- `Driver.kind` value `"expected-finish"`
- `diagnosticCodes.C0705`
- `diagnosticCodes.C0706`
- `Diagnostic.code` value `"C0705"`
- `Diagnostic.code` value `"C0706"`
- `ExpectedFinishLeftOut`
- `P6Read.expectedFinishesLeftOut`
- `P6Conflict.expectedFinish`
- `NotComparedReason.kind` value `"logic-past-expected-finish"`

### Changed

- `P6Difference.p6`: `string` → `number | string`
- `P6Difference.date`: `string literal` → `string literal | undefined`
- `P6Difference.opencpm`: `string` → `number | string`
- `Activity.progress.remaining`: `number` → `number | undefined`

### Removed

- `P6Read.useExpectedFinishDates`
- `RecordedLimitation` value `"expected-finish"`

### Notes

- Each activity's result shows its Planned, Remaining, Actual and At Completion durations in work hours, and its duration % complete. A level of effort has none yet. No date, float value or critical flag changes.
- The import keeps the Remaining and At Completion durations P6 stored, as `durations` beside each activity's `stored` dates, and `compareWithP6` compares them. An activity whose dates all match and whose durations don't is now `unexplained`, with an empty `throwsOff`.
- An activity or milestone can hold P6's Expected Finish, `expected-finish` in the text, and its remaining duration is worked out from the date. An activity in progress has `remaining` or `expectedFinish`, so check which before reading `remaining`.
- `importP6Xml` brings Expected Finish dates in, and `exportP6Xml` writes them back. Dates the import leaves out are in `expectedFinishesLeftOut`, which replaces `useExpectedFinishDates`: the option was off in P6 when their `reason` is `option-off`.
- `compareWithP6` now compares activities and milestones with an Expected Finish. A date changed without F9 is a new kind of conflict, `expected-finish`. When an FF or SF needs an activity to finish later than its Expected Finish, it's `not-compared`, with the new reason `logic-past-expected-finish`, because Primavera Cloud's dates can change from one F9 to the next.
- `opencpm check` ends with a list of the expected finishes, when there are any: each date, the finish, the durations and the total float.
- A `P6Difference` is now a date or a duration. Check `date` before reading `workMinutes`: a duration has neither, and its `p6` and `opencpm` are work minutes.

## 0.7.1

No change to the public API.

### Notes

- Once an activity has started, a Finish On or Finish On or After constraint no longer moves its early dates, as in Primavera Cloud. Finish On still holds its late finish. Dates, float and the critical path change in a schedule that has one later than the activity's remaining work.
- `compareWithP6` no longer calls such an activity `stale` because of that constraint.

## 0.7.0

### Added

- `P6Conflict`
- `P6Comparison`
- `P6Difference`
- `compareWithP6`
- `NotComparedReason`

### Notes

- `compareWithP6` compares OpenCPM's early and late dates with the ones stored in a P6 XML file, and gives each activity one result. Section 6 of the guide says what each result means, and which edits made without F9 don't show up as `stale`.

## 0.6.0

No change to the public API.

### Notes

- `importP6Xml` names the item, the field and the problem in every message, in P6's words.
- `where.path` from `importP6Xml` is now always a place in the P6 file, such as `Project.Activity[7].PlannedDuration`. It used to be a place in the schedule (`activities[7].duration`) for some problems, and empty for C0802. An app that reads it has to change.
- One mistake in a P6 file is reported once.
- `opencpm import p6-xml` prints refusals without codes or list positions.
- The P6 XML import says when a file has relationships but no activities, or a relationship to an activity that isn't in the file, and to export it from P6 again. Both used to be reported as a link to an activity outside the project, which is now said only when the relationship names two projects.

## 0.5.0

### Added

- `Schedule.codes`
- `Activity.codes[].value.[$brand]`
- `ScheduleInput.codes`
- `diagnosticCodes.C0513`
- `diagnosticCodes.C0514`
- `diagnosticCodes.C0515`
- `Diagnostic.code` value `"C0513"`
- `Diagnostic.code` value `"C0514"`
- `Diagnostic.code` value `"C0515"`
- `diagnosticCodes.C0104.summary` value `"A project, calendar or code file holds a second block"`
- `Calculated.codes`
- `diagnosticCodes.C1003`
- `Diagnostic.code` value `"C1003"`
- `diagnosticCodes.C0511`
- `diagnosticCodes.C0512`
- `Diagnostic.code` value `"C0511"`
- `Diagnostic.code` value `"C0512"`
- `diagnosticCodes.C1004`
- `Diagnostic.code` value `"C1004"`
- `diagnosticCodes.C0803`
- `Diagnostic.code` value `"C0803"`
- `diagnosticCodes.C0802`
- `Diagnostic.code` value `"C0802"`
- `ShortenedName`
- `P6Read.shortenedNames`

### Changed

- `ExportResult.xml`: `string | undefined` → `string`
- `ExportResult.diagnostics[].severity`: `string literal | undefined` → `string literal`

### Removed

- `diagnosticCodes.C1001`
- `Diagnostic.code` value `"C1001"`
- `ExportResult.diagnostics[].code` value `"C0101"`
- `ExportResult.diagnostics[].code` value `"C0102"`
- `ExportResult.diagnostics[].code` value `"C0103"`
- `ExportResult.diagnostics[].code` value `"C0104"`
- `ExportResult.diagnostics[].code` value `"C0105"`
- `ExportResult.diagnostics[].code` value `"C0106"`
- `ExportResult.diagnostics[].code` value `"C0107"`
- `ExportResult.diagnostics[].code` value `"C0108"`
- `ExportResult.diagnostics[].code` value `"C0109"`
- `ExportResult.diagnostics[].code` value `"C0110"`
- `ExportResult.diagnostics[].code` value `"C0201"`
- `ExportResult.diagnostics[].code` value `"C0202"`
- `ExportResult.diagnostics[].code` value `"C0203"`
- `ExportResult.diagnostics[].code` value `"C0204"`
- `ExportResult.diagnostics[].code` value `"C0301"`
- `ExportResult.diagnostics[].code` value `"C0302"`
- `ExportResult.diagnostics[].code` value `"C0401"`
- `ExportResult.diagnostics[].code` value `"C0402"`
- `ExportResult.diagnostics[].code` value `"C0403"`
- `ExportResult.diagnostics[].code` value `"C0404"`
- `ExportResult.diagnostics[].code` value `"C0405"`
- `ExportResult.diagnostics[].code` value `"C0406"`
- `ExportResult.diagnostics[].code` value `"C0407"`
- `ExportResult.diagnostics[].code` value `"C0408"`
- `ExportResult.diagnostics[].code` value `"C0501"`
- `ExportResult.diagnostics[].code` value `"C0502"`
- `ExportResult.diagnostics[].code` value `"C0503"`
- `ExportResult.diagnostics[].code` value `"C0504"`
- `ExportResult.diagnostics[].code` value `"C0505"`
- `ExportResult.diagnostics[].code` value `"C0506"`
- `ExportResult.diagnostics[].code` value `"C0507"`
- `ExportResult.diagnostics[].code` value `"C0509"`
- `ExportResult.diagnostics[].code` value `"C0510"`
- `ExportResult.diagnostics[].code` value `"C0516"`
- `ExportResult.diagnostics[].code` value `"C0601"`
- `ExportResult.diagnostics[].code` value `"C0602"`
- `ExportResult.diagnostics[].code` value `"C0603"`
- `ExportResult.diagnostics[].code` value `"C0604"`
- `ExportResult.diagnostics[].code` value `"C0607"`
- `ExportResult.diagnostics[].code` value `"C0701"`
- `ExportResult.diagnostics[].code` value `"C0702"`
- `ExportResult.diagnostics[].code` value `"C0801"`
- `ExportResult.diagnostics[].code` value `"C0901"`
- `ExportResult.diagnostics[].code` value `"C0902"`
- `ExportResult.diagnostics[].code` value `"C0903"`
- `ExportResult.diagnostics[].code` value `"C0904"`
- `ExportResult.diagnostics[].code` value `"C0910"`
- `ExportResult.diagnostics[].code` value `"C0911"`
- `ExportResult.diagnostics[].code` value `"C0913"`
- `ExportResult.diagnostics[].code` value `"C0915"`
- `ExportResult.diagnostics[].code` value `"C0916"`
- `diagnosticCodes.C0104.summary` value `"A project or calendar file holds a second block"`

### Notes

- The P6 XML import reads an open activity's remaining early and late dates when it has no early or late date, as in an export from P6 Professional, which writes only the remaining ones. Its stored dates were empty before. The remaining dates no longer count as not read.
- A schedule carries its activity code dictionary in `codes`: each code's scope, max length, secure flag, sort order and values, each value with its description, sort order and color. C0513, C0514 and C0515 report a value over its code's max length, a code defined twice and a value defined twice.
- An activity can only use a code and value declared in a code file: an undeclared code gives C0511 and an undeclared value C0512, each with a suggestion when a declared one is close. A schedule that used activity codes before must declare them.
- A code type is at most 40 characters and a value 1 to 60, as in P6. An empty value, like `Phase=""`, no longer loads.
- A file that starts with `code` declares one activity code and its values; `writeProject` writes each code to its own file under `codes/`. `code` is now a reserved word, so it can't be an Activity ID or a calendar ID.
- The calculated JSON lists the activity codes in display order, each value with its description and color, so a Gantt can group by code without reading the text.
- The P6 XML import keeps every activity code type and value, used or not, with its scope, max length, secure flag, sort order, description and color. A value under another value stops the import (CPM-65).
- The P6 XML export writes every declared code type and value in display order, numbering any without a sort order 10, 20, 30. A Global code goes at the top of the file; an EPS code goes inside the project as a Project code, with the warning C1003.
- `exportP6Xml` always returns XML. C1001 is gone: the language now holds a code to P6's lengths, so there is nothing left for the export to refuse.
- `readSchedule` runs the same checks on data that `parseProject` runs on text. Data with an unnamed WBS node, a repeated Activity ID, an unknown predecessor or a loop now comes back with diagnostics and no `schedule`; before, it loaded, `calculate` reported it and `writeProject` wrote text that wouldn't read back. `importP6Xml` still reads a P6 file with a loop.
- The P6 XML import keeps a space at the start or end of a name, a WBS code, a code value or a code description. It dropped them before, so WBS siblings `SITE` and `SITE ` came in with one path.
- `node_modules` can't be a WBS code: text gives C0204, and data or a P6 import C0801. `writeProject` names a folder after each WBS code and `readProjectFolder` skips `node_modules`, so those activities used to go missing.
- The P6 XML import stops with C0801, naming the activities, when an activity has no planned duration, an activity in progress has no remaining duration, or a relationship has no lag. Each used to come in as zero. A project set to Critical Float with no float limit still reads as `float-at-most 0d`.
- Under Retained Logic, a complete activity whose predecessor isn't complete passes that predecessor's logic on to its successors, as in P6: a successor waits for the open predecessor's early finish, and the open predecessor's late finish waits for the successor's late start, along any chain of complete activities. Those successors used to start at the data date.
- A lag that started before the data date counts only for what is left of it, as in Primavera Cloud: the lag less the work time used up on the lag calendar, never below 0. This covers SS and SF lags from a started activity, and every lag out of a complete activity that passes logic on, which is now measured from the open predecessor's early finish instead of the actual finish. Into a complete activity, such a lag holds back nothing in the forward pass and still counts in the backward pass. Only a positive SS lag from a started activity used to shrink, always on the predecessor's calendar.
- The P6 XML import refuses a file that is cut off, or whose tags aren't all closed and matched. Before, some cut-off files imported with activities or relationships missing and no message.
- The P6 XML import refuses a file with stray markup, such as a `<!foo>` between two activities, which used to hide everything after it in the project. A processing instruction, such as `<?note it's?>`, no longer blanks the name it sits in, hides activities or stops the import.
- When OpenCPM itself breaks, every command says it's a bug in OpenCPM and not an error in the schedule, with the version, where to report it and the details, and exits with the new code 3. A crash used to exit 1, the same as a schedule with an error, or say the P6 file couldn't be imported.
- A file or folder the command can't read or write gets one line that names it and says why, such as `can't be read: permission denied`, and exit code 1. It used to print a stack trace.
- Reading only the first line of a long output, as `opencpm schedule <folder> | head -1` does, no longer crashes, and the exit code is the one the command earned. When the output can't be saved in full, one line says why and the command exits 1; a file cut off when space ran out partway used to exit 0.
- The P6 XML import stops with C0502, naming both nodes, when two WBS nodes side by side have one code. They used to come in as one node, and the second name was lost. `writeProject` keeps both names when it's handed such a schedule, so its text gives C0502 too.
- `writeProject` adds `-2` to a WBS folder or a file whose name a Mac's disk would treat as the same as another's: `é` stored as one character or as `e` plus an accent, `ß` and `ss`, `ﬁ` and `fi`, `σ` and `ς`. On a Mac the second used to replace the first, and its activities or its activity code were lost with no message.
- `writeProject` adds `-2` to one of two activity files whose names a Mac's disk would treat as the same, such as `Slab.cpm` and `slab.cpm`. It used to return both names, so on a Mac one file replaced the other and its activities were lost with no message.
- `readSchedule` and the P6 XML import count an emoji as two characters against P6's length limits, as P6 and `parseProject` do. A project name of 60 emoji used to load as data, and `parseProject` then refused the text `writeProject` made from it. A project ID now counts the same way, in text too.
- The P6 XML export writes a character XML can't hold, such as an invisible control character in a name, as `�`, with the warning C1004 naming the character. Before, it wrote the character as it was with no warning, and the file wasn't valid XML.
- A carriage return in a name survives a P6 XML export and import. It used to come back as a line break.
- The P6 XML import reads a character written as a number code: `Caf&#233;` comes in as `Café`. It used to come in as the code.
- The P6 XML export keeps an activity on its own WBS node and code value when a WBS code, a code or a value holds the invisible character 0. The export used to take the WBS code `A`, character 0, `B` for the path `A.B`, and could put the activity on the other one.
- The P6 XML import refuses an activity code whose value belongs to another code type, naming the activity and both ObjectIds. The activity used to come in with the value's name under the wrong code type.
- A calculated date outside the years 0000 to 9999 stops the calculation with C0803, naming the activity where the dates first pass the limit, so `calculate` returns `calculated: false` and `opencpm schedule` exits 1. A duration or a lag typed with too many zeros used to print a finish such as `10038-04-09T16:00`, which the published schema rejects, and a long chain of them never finished calculating.
- A date that means 24:00 on 9999-12-31, such as `finish-by 9999-12-31` on a round-the-clock calendar, gives C0201 with the file and line of its activity or project, and says it falls past the year 9999. It used to give C0801 with a pattern and no file or line.
- The P6 XML import refuses a file with a number code for a character XML doesn't allow, such as `&#1;`, and names the code. Most of these characters used to be dropped from the name with no message.
- `writeProject` writes a finish at 0000-01-01 00:00 in full. It used to write `00-1-12-31`, which didn't read back.
- `importP6Xml` no longer throws when it can't import a P6 file. It returns no `read` and the new code C0802, with the message it used to throw. An app that caught the error checks for a missing `read` instead. An error thrown on a file's text is now always a bug in OpenCPM.
- The P6 XML import cuts a project or WBS name over 100 characters, or an activity name over 120, to the most P6 Professional holds, and lists the full name in `shortenedNames` and in what `opencpm import p6-xml` prints. Primavera Cloud allows 255, and one long name used to stop the whole import with C0801. An ID, a WBS code or an activity code over its limit still does.
- `hours-per-day` is from 1 to 24, in text, in data and in a P6 XML import. OpenCPM used to take 0.5, which P6's XML schema and Primavera Cloud's import both refuse. Data out of range now gets one message with the range.

## 0.4.0

### Removed

- `diagnosticCodes.C0914`
- `Diagnostic.code` value `"C0914"`

### Notes

- `writeProject` cuts a WBS file name to 255 bytes, whole characters at a time. A 100-character WBS name in Chinese or Japanese used to make a file name too long for any file system to save.
- A schedule set to Retained Logic is calculated, matching P6 on two real updates.
- Under Progress Override, a started activity's remaining duration now also follows its SF predecessors, as in P6.

## 0.3.1

### Added

- `WbsNode.sortOrder`
- `diagnosticCodes.C0516`
- `Diagnostic.code` value `"C0516"`

### Notes

- A WBS line can carry a sort order: `wbs SITE.UTIL "Site Utilities" sort-order 10`. Siblings list by sort order, or by code when none has one, where `2` comes before `10`. C0516 reports siblings where only some have a sort order.
- The calculated WBS rollups come in that order. Before, they came in plain text order, which put `10` before `2`.
- The P6 XML import keeps the WBS `SequenceNumber` as the sort order, and the export writes it back, or 10, 20, 30 in display order for a group that has none.
- The package ships this changelog as `CHANGELOG.md`.

## 0.3.0

### Changed

- `compile` → `calculate`
- `Compiled` → `Calculated`

### Notes

- The command `opencpm compile` is now `opencpm schedule`.

## 0.2.1

No change to the public API.

### Notes

- Public functions throw on bad input instead of answering. Before, `formatWorkTime` returned "0d", `summarizeNotRead` invented a summary, and `exportP6Xml` wrote `NaN` durations into P6 XML.

## 0.2.0

### Changed

- `ActivityResult.totalFloatMinutes` → `ActivityResult.totalFloatHours`
- `ActivityResult.freeFloatMinutes` → `ActivityResult.freeFloatHours`

### Notes

- Float in the compiled output is in work hours, not minutes.

## 0.1.2

No change to the public API.

## 0.1.1

No change to the public API.

## 0.1.0

First release.
