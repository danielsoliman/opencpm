# Changelog

What changed in the public API of `opencpm`, newest first. A test checks every line under Added, Changed and Removed against the API itself. Notes cover behavior and aren't checked.

## Unreleased

### Notes

- The P6 XML import reads an open activity's remaining early and late dates when it has no early or late date, as in an export from P6 Professional, which writes only the remaining ones. Its stored dates were empty before. The remaining dates no longer count as not read.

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
