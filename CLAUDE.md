# CLAUDE.md — OpenCPM

**Naming:** the language is **OpenCPM** in prose, `opencpm` where code needs lowercase (the command, packages **`@opencpm/*`**); schedule files are **`.cpm`**. The name reads like OpenAPI: a standard others build on, and "CPM" tells schedulers and developers which kind of schedule it is. Tagline: "Schedule as code." The sister project is Loft (`~/dev/loft`).

This file says *why*, so decisions made in any session stay consistent. The specs, decisions and research live in Linear, team **OpenCPM** (key `CPM`), not in this repo.

## The one-paragraph vision

OpenCPM is "TypeScript for CPM schedules": typed, declarative, diffable text that compiles to a calculated schedule. It is to P6 what Loft is to Revit. A desktop app (git underneath for version history) and a cloud app both edit the same project. P6 XML comes in and goes out without losing data, so a scheduler can move a schedule between P6 and OpenCPM freely; XER is planned (CPM-7). `@opencpm/lang` runs anywhere, a browser included, so app builders can use it as the engine behind their own scheduling apps.

## Rules live in tests, not in this file

Anything that must be remembered becomes a test. A rule here names the test that enforces it; until that test can be written, it names the Linear issue to write it. A new rule, a correction, or a decision that would otherwise be "remember to…" gets a test or an issue in the same change, never only a line of prose. When a test lands, replace the issue key below with the test's path. Every path after a → exists. → `tests/claude-md.test.mjs`

## Principles

1. **Declarative data, never a program.** No loops, conditionals or runtime state. Repeated activities are written out.
2. **One-way calculation.** text → `parse` → `Schedule` → `calculate` → computed dates, float and critical path. Computed values are never written back into the text, and nothing downstream (exports, viewers) changes the `Schedule`. → `packages/lang/test/one-way.test.ts`
   - **2a. The calculated output is JSON.** A typed result (dates, float, critical path, WBS rollups, diagnostics) that saves as JSON. It's rebuilt from the text, never edited, and never committed, except the README's example, `examples/clinic/calculated.json`, which a test holds to what `opencpm schedule` prints; the Gantt, the logic diagram and Delay Brief read it. The P6 export reads the `Schedule` instead, because P6 calculates its own dates. → `packages/lang/test/calculated-json.test.ts`, `packages/lang/test/schemas.test.ts`, `packages/opencpm/test/readme.test.ts`
3. **A project is a set of `.cpm` files.** Folders and file names never carry meaning; they only name files for error messages. The parser takes `{ path, source }` files and never touches the disk, so the desktop app, the cloud app and the command line each read files their own way. → `packages/lang/test/rename.test.ts`
4. **Four file kinds, told apart by the first word.** `project`: exactly one per project, holding only the project block (dates, default calendar, schedule options). `calendar`: one calendar per file and nothing else; its ID is written in the text. `code`: one activity code per file, holding its values. Everything else holds `wbs` lines and activities. → `packages/lang/test/file-kinds.test.ts`, `packages/lang/test/rename.test.ts`
5. **Each piece of state has one owner.** The text owns what is authored; the compiler owns what is computed. Importers build a `Schedule` and `writeProject` turns it into text: the only way text is ever generated. → `packages/lang/test/round-trip.test.ts`, `packages/p6-xml/test/fixtures.test.ts`
6. **Lossless P6 round trip.** P6 XML imports and exports with no data loss, and XER will too (planned, CPM-7), targeting the data both formats carry (the lowest common denominator). No opaque passthrough: anything OpenCPM does not model yet, the importer lists by name, never drops silently. P6 GUIDs and ObjectIds are not kept; activities link by Activity ID. Every limit, such as a name's length or the hours per day, is the tighter of P6 Professional's and Primavera Cloud's, so a schedule fits both. → CPM-7, `packages/p6-xml/test/xml-round-trip.test.ts`, `packages/lang/test/p6-limits.test.ts`
7. **Real P6 schedules must load.** Open ends and multiple starts are warnings; logic loops are errors. House rules for AI-authored schedules live in `LANGUAGE.md`, not in the parser. → `packages/p6-xml/test/fixtures.test.ts`
8. **P6's vocabulary.** "Activity," never "task." Types: `activity` (P6's Task Dependent), `milestone start` / `milestone finish`, `level-of-effort`. Resource Dependent waits for resources. WBS Summary is not a type: the compiler rolls up every WBS node. Constraints use P6's names spelled out (`start-on-or-after`, `as-late-as-possible`), one per activity; secondary and mandatory constraints aren't in OpenCPM yet (`docs/limitations.md`). → `packages/lang/test/vocabulary.test.ts`
9. **Work time in days, hours and minutes.** P6 stores durations, lags and float in hours, and real exports hold durations that aren't whole days, so whole days alone would lose data. Durations and lags are written with `d`, `h` and `m`. A `d` is the calendar's `hours-per-day`: a duration converts on the activity's calendar, a lag on the predecessor's. → `packages/lang/test/work-time.test.ts`, `packages/lang/test/values.test.ts`
10. **P6 is the answer key.** The compiler is tested against the early and late dates and float that P6 itself computed and stored in real exports, and against the dates, total float, free float and critical flags Primavera Cloud calculated for eighteen made-up schedules, and against the level of effort dates P6 Professional calculated for one more. What no answer key covers is held by rules: every date is allowed by the logic and held by something, on random logic, on every P6 schedule, and in every test that calculates. → `packages/p6-xml/test/p6-check.test.ts`, `packages/p6-xml/test/primavera-cloud.test.ts`, `packages/p6-xml/test/p6-professional.test.ts`, `packages/lang/test/calculation-rules.test.ts`, `packages/p6-xml/test/calculation-rules.test.ts`, `tests/checked-calculation.test.mjs`

## Packages

| Package | Job |
|---|---|
| `@opencpm/lang` | `schema/` (what may exist), `parser/` (reading text), `writer/` (writing text), `compiler/` (CPM). No UI and no file-format code. |
| `opencpm` | The one package on npm: the public API (`src/index.ts`) and the command, `opencpm check`, `opencpm schedule` (OpenCPM's F9), `opencpm import p6-xml`, `opencpm export p6-xml` and `opencpm --version`. Bundles `@opencpm/lang` and `@opencpm/p6-xml` |
| `@opencpm/xer` | XER import and export (planned, CPM-7) |
| `@opencpm/p6-xml` | P6 XML import and export, and `compareWithP6`, which compares OpenCPM's dates with the ones stored in the file |
| `@opencpm/msp-xml` | MS Project XML import and export (planned, CPM-161) |

Format packages depend on `@opencpm/lang`, never the other way. Import and export of one format live in one package because they share the format's field definitions. → `packages/lang/test/runs-anywhere.test.ts`

The table lists every package that exists; any other row is marked planned, with its issue. → `tests/claude-md.test.mjs`

`src` holds only what ships. Code that only tests, scripts and the docs generator use lives in the package's `testkit/`; no `src` file imports it, or a Node module. → `tests/src-imports.test.mjs`

## TypeScript

Branded types for values of the same plain type that mean different things (Activity ID, WBS code, calendar ID, date, workdays). Unions by kind so bad states can't be written: a milestone has no duration, an activity can't have an actual finish without an actual start. Outside data (XER, XML, `.cpm` text) is untyped until parsed at the boundary. One diagnostic shape with stable codes, as in Loft (`packages/lang/src/schema/diagnostic.ts`).

## Where things live

- **Specs, decisions, research:** Linear, team OpenCPM.
- **The owner's name** appears in no file except `README.md`, `packages/opencpm/package.json` (its `author`), `docs/docs.json` and `docs/index.mdx` (the social links in the site footer and on the landing page). → `tests/owner-name.test.mjs`
- **The language reference:** `LANGUAGE.md`, written for the AI agents that author `.cpm`; skills built on OpenCPM ship it, and none lives in this repo. Any change to the syntax updates it in the same commit. → `packages/lang/test/language-samples.test.ts`
- **The published package:** `pnpm bundle` stages everything npm publishes into `packages/opencpm/dist/`: the one file `opencpm.mjs`, its types, the agent guide (`packages/opencpm/README.md`), `LANGUAGE.md`, `CHANGELOG.md`, `LICENSE` and the JSON Schemas, each but `LICENSE` marked with the version. `opencpm.mjs` is both the command and the library; it has no imports, so a skill can carry it into an AI's sandbox and a page can load it, and it runs without Node except for the commands and `readProjectFolder`. Built, never committed, and published only by `.github/workflows/publish.yml` from a `v*` tag. A release starts with `pnpm release <version>`: it refuses a version below what the changes need, moves `## Unreleased` under the version, sets `VERSION` and the manifest, and regenerates the report and the docs; it commits, tags and pushes nothing. Every pull request's CI also runs `pnpm release` to the next version and then the suite, so a test that assumes `VERSION` is the last tag fails before a release does. → `tests/release-state.test.mjs` (the release PR's state), `packages/opencpm/test/staged.test.ts` (what ships), `packages/opencpm/test/release.test.ts` (`pnpm release`), `packages/opencpm/test/bundle.test.ts` (no imports), `packages/opencpm/test/no-node.test.ts` (runs without Node), `packages/opencpm/test/guide.test.ts` (the guide's code works), `packages/opencpm/test/publish-workflow.test.ts`
- **The public API:** exactly the names `packages/opencpm/src/index.ts` lists, each by name, never `export *`. → `packages/opencpm/test/public-api.test.ts`
- **Bad input:** a public function handed the wrong kind of value, such as a `Schedule` with a duration missing, throws, naming what was wrong. It never answers with a made-up value, because callers use plain JavaScript and no type stops them. The three functions that read outside data return diagnostics for problems in it: `parseProject` for `.cpm` text, `importP6Xml` for P6 XML text, and `readSchedule` for any data at all. → `packages/opencpm/test/bad-input.test.ts`
- **The frozen API:** `packages/opencpm/opencpm.api.md`, API Extractor's report of every public type and the zod schemas behind them, generated by `pnpm --filter ./packages/opencpm api-report` and never edited. A public name without a doc comment fails the build. → `packages/opencpm/test/api-report.test.ts`
- **The changelog:** `CHANGELOG.md`, what changed in the public API by release, newest first, under `## Unreleased` until the next one. A test compares the API report at each release tag with the next, and the last tag's with today's, and fails on a change with no line, a line with no change, or a version bump too small for the change; `pnpm changelog` writes the missing lines. Behavior goes in a section's Notes, which nothing checks. → `packages/opencpm/test/changelog.test.ts`
- **The docs site:** `docs/`, a Mintlify site. Every page but the landing page, the Quickstart, Update a schedule with field dates, Why your AI needs OpenCPM, Importing from P6, Checking against P6 and the two how-to pages (Read a P6 XML file in JavaScript, Calculate the critical path in JavaScript) is written by `pnpm docs:generate` from its source (`LANGUAGE.md`, the guide, `CHANGELOG.md`, the codes, the command list) and never edited by hand. A hand-written page shows only commands and scripts a test runs, with the output they print; its scripts are `.mjs` that also type-check as TypeScript. CI runs Mint's own check (`pnpm --filter docs check`) on every pull request, since only Mint knows which files it serves. → `docs/test/generated.test.ts`, `docs/test/handwritten.test.ts`, `docs/test/navigation.test.ts`, `docs/test/ci.test.ts`
- **The one sentence that says what OpenCPM is:** the `description` in `packages/opencpm/package.json`, with the site's address as its `homepage`. The landing page's description, `llms.txt` and `README.md` carry it word for word; the GitHub repo's About is set by hand to match. `pnpm docs:generate` gives every generated page a description and lists each page in `llms.txt` by its title and description. → `docs/test/description.test.ts`, `docs/test/generated.test.ts`
- **The docs' voice:** a CPM scheduler writing for a construction scheduler, in P6's words. The site's own words never say task, dependency, slack, deadline, graph or DAG; it says activity, relationship or logic, float, constraint, logic diagram. Copied text (`LANGUAGE.md`, the guide, command output) keeps its own voice. → `docs/test/voice.test.ts`
- **The README's example schedule:** `examples/clinic`, shown file for file in `README.md` with its `opencpm check` output, and its `opencpm schedule` output committed as `examples/clinic/calculated.json`, which `pnpm docs:generate` writes along with the docs pages that carry the version. → `packages/opencpm/test/readme.test.ts`
- **Temporary files:** `.scratch/` (gitignored), never `/tmp`. → `tests/rules.test.mjs`
- **Rules on how code is written:** in `src`, no comments except doc comments, every zod object strict, and no clock, random number or machine locale, so the same text always gives the same output. No test skips itself, except the ones `tests/rules.test.mjs` lists, and in CI those fail instead (`tests/fail-on-skip.mjs`, which `pnpm test` turns on when `CI` is set). → `tests/rules.test.mjs`
- **The suite in CI:** split into parts that run at the same time, listed in `.github/workflows/test.yml`; a package missing from the list fails. → `tests/ci-parts.test.mjs`
- **After a merge:** the push to `main` skips the suite only when the merge changed nothing: the branch already held all of `main`, the merged files are the branch's, and a run for a pull request from this repo into `main` passed on that commit (the run's title says which branch it goes into). Anything else, a failed lookup included, runs every job. → `tests/merged-tree.test.mjs`
- **Pull requests from forks:** GitHub gives them no secrets, so there, and nowhere else, a missing `FORBIDDEN_WORDS` or `P6_SCHEMA` secret is a notice and the tests that need its file may skip; any other skip still fails. No workflow runs on an event that would give a fork's code the secrets, such as `pull_request_target`. → `tests/private-files-ci.test.mjs`
- **Real P6 exports as test fixtures:** committed only after the anonymizer replaces project names and numbers. The originals never enter the repo. A fixture keeps its number: a rerun of the anonymizer finds each fixture's original by its activities' ObjectIds and P6's dates, gives a new original the next free number, and writes nothing when a fixture matches no original. → `packages/p6-xml/test/safety.test.ts`, `packages/p6-xml/test/fixtures.test.ts`, `packages/p6-xml/test/regenerate.test.ts`
- **The P6 originals, the Python simulator and the forbidden-words list:** the owner's private `opencpm-private` repo, whose README says how to use them. `OPENCPM_FORBIDDEN_WORDS` holds the list's path, and CI reads the list from the `FORBIDDEN_WORDS` secret. → `packages/p6-xml/test/safety.test.ts`
- **Primavera Cloud's answers:** the `primavera-cloud.json` beside each schedule that `ANSWERED_BY_PRIMAVERA_CLOUD` in `packages/p6-xml/test/fixtures.ts` lists: made-up schedules only, and never edited, by hand or to match OpenCPM. Refresh them when one of those schedules changes, or when the calculation changes on purpose and the test fails:
  1. `pnpm --filter @opencpm/p6-xml primavera-cloud export .scratch/answers` writes each schedule as `<name>.xml`, under a new project code. Schedule names after the folder, as in `expected-retained expected-override`, do only those, here and in step 3.
  2. For each, with `opc.ts` in `opencpm-private` (its README has the commands) and the product `opencpm`: `import` the file, `schedule` the project, then `activities <projectId> .scratch/answers/<name>.json`. Check that the options in the schedule log are the file's.
  3. `pnpm --filter @opencpm/p6-xml primavera-cloud save .scratch/answers` keeps only the compared values: no project or workspace ID.
  4. `delete` the projects you made. If the test still fails, OpenCPM is wrong, not the answers.

  → `packages/p6-xml/test/primavera-cloud.test.ts`
- **P6 Professional's answers:** `packages/p6-xml/fixtures/loe-professional/professional.json`, what P6 Professional 23.12 calculated for the levels of effort in that made-up schedule on its second F9. The script beside the P6 files in `opencpm-private` (`p6-working/professional/LOEPRO/`) makes it from P6's export; it's never edited, by hand or to match OpenCPM. → `packages/p6-xml/test/p6-professional.test.ts`
- **P6's XML schema:** every P6 XML export the P6 XML tests make is checked with `xmllint` against P6's own schema, `p6apibo.xsd`. It is Oracle's file, so it lives in the owner's private `opencpm-private` repo and never enters this one. `OPENCPM_P6_SCHEMA` holds its path (default `.scratch/p6apibo.xsd`; without it the check is skipped), and CI reads it from the `P6_SCHEMA` secret. → `packages/p6-xml/test/p6-schema.test.ts`

## Commands

```bash
pnpm install
pnpm test
pnpm test:quiet   # the same run, printing only the failures
pnpm test ./packages/lang   # one package
pnpm test repo   # only the repo's own tests, in tests/
pnpm test ./packages/p6-xml --shard=1/2   # half of one package's test files
pnpm mutation mutation/calculation.config.mjs   # breaks the calculation about 1,000 ways and lists each break no test caught; about 20 minutes
pnpm mutation mutation/p6-xml.config.mjs   # the same for the P6 XML reader and writer
pnpm mutation mutation/compare.config.mjs   # the same for the comparison with P6's stored dates
```

Mutation testing is run by hand, never in CI. Its reports are `.scratch/mutation/*.html`. The random tests use one fixed seed there; `MUTATION_SEED=<n>` changes it.
