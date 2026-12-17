# Changelog

What changed in the public API of `opencpm`, newest first. A test checks every line under Added, Changed and Removed against the API itself. Notes cover behavior and aren't checked.

## Unreleased

### Added

- `WbsNode.sortOrder`
- `diagnosticCodes.C0516`
- `Diagnostic.code` value `"C0516"`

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
