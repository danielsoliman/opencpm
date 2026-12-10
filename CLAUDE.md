# CLAUDE.md — batten

**Naming:** the language is **batten** (lowercase in code and prose; "Batten" only sentence-initially), schedule files are **`.batten`**, packages are **`@batten/*`**. The name comes from the loftsman's batten, the sister project being Loft (`~/dev/loft`).

This file says *why*, so decisions made in any session stay consistent. The specs, decisions and research live in Linear, team **batten** (key `BAT`), not in this repo.

## The one-paragraph vision

Batten is "TypeScript for CPM schedules": typed, declarative, diffable text that compiles to a calculated schedule. It is to P6 what Loft is to Revit. A desktop app (git underneath for version history) and a cloud app both edit the same project. P6 XML and XER come in and go out without losing data, so a scheduler can move a schedule between P6 and Batten freely.

## Principles

1. **Declarative data, never a program.** No loops, conditionals or runtime state. Repeated activities are written out.
2. **One-way compile.** text → `parse` → `Schedule` → `compile` → computed dates, float and critical path. Computed values are never written back into the text, and nothing downstream (exports, viewers) changes the `Schedule`.
3. **A project is a set of `.batten` files.** Folders and file names never carry meaning; they only name files for error messages. The parser takes `{ path, source }` files and never touches the disk, so the desktop app, the cloud app and the command line each read files their own way. Same rule as Loft (`packages/lang/src/parser/projectFiles.ts`).
4. **Three file kinds, told apart by the first word.** `project`: exactly one per project, holding only the project block (dates, default calendar, schedule options). `calendar`: one calendar per file and nothing else; its ID is written in the text. Everything else holds `wbs` lines and activities.
5. **Each piece of state has one owner.** The text owns what is authored; the compiler owns what is computed. Importers build a `Schedule` and `print` turns it into text: the only way text is ever generated.
6. **Lossless P6 round trip.** XER and P6 XML import and export with no data loss, targeting the data both formats carry (the lowest common denominator). No opaque passthrough: anything Batten does not model yet, the importer lists by name, never drops silently. P6 GUIDs and ObjectIds are not kept; activities link by Activity ID.
7. **Real P6 schedules must load.** Open ends and multiple starts are warnings; logic loops are errors. House rules for AI-authored schedules live in the skill, not in the parser.
8. **P6's vocabulary.** "Activity," never "task." Types: `activity` (P6's Task Dependent), `milestone start` / `milestone finish`, `level-of-effort`. Resource Dependent waits for resources. WBS Summary is not a type: the compiler rolls up every WBS node. Constraints use P6's names spelled out, including `mandatory-start` and `mandatory-finish`, with primary and secondary constraints.
9. **Whole workdays for now.** Durations and lags are whole days; `h` and `m` suffixes are reserved for hours and minutes later, which must be a change inside the compiler, not to every file.
10. **P6 is the answer key.** The compiler is tested against the early and late dates and float that P6 itself computed and stored in real exports.

## Packages

| Package | Job |
|---|---|
| `@batten/lang` | `schema/` (what may exist), `parser/` (reading text), `compiler/` (CPM). No UI and no file-format code. |
| `@batten/xer` | XER import and export |
| `@batten/p6-xml` | P6 XML import and export |
| `@batten/msp-xml` | MS Project XML (later) |

Format packages depend on `@batten/lang`, never the other way. Import and export of one format live in one package because they share the format's field definitions.

## TypeScript

Branded types for values of the same plain type that mean different things (Activity ID, WBS code, calendar ID, date, workdays). Unions by kind so bad states can't be written: a milestone has no duration, an activity can't have an actual finish without an actual start. Outside data (XER, XML, `.batten` text) is untyped until parsed at the boundary. One diagnostic shape with stable codes, as in Loft (`packages/lang/src/schema/diagnostic.ts`).

## Where things live

- **Specs, decisions, research:** Linear, team batten.
- **The agent skill:** `skills/batten/SKILL.md`. Any change to the syntax updates the skill in the same commit.
- **Temporary files:** `.scratch/` (gitignored), never `/tmp`.
- **Real P6 exports are client project data.** Never commit them. Committed test fixtures are synthetic.

## Commands

```bash
pnpm install
pnpm test
```

# Owner preferences

The model ladder and general preferences from Loft apply here. For Batten, talk to Daniel as the P6 expert he is, not as a BIM manager:

@~/.claude/loft-preferences.md
