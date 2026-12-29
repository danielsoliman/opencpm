<p align="center"><img src="brand/mark.svg" width="72" alt="OpenCPM"></p>

<h1 align="center">OpenCPM</h1>

<p align="center"><strong>Schedule as code.</strong></p>

<p align="center"><a href="https://www.npmjs.com/package/opencpm"><img src="https://img.shields.io/npm/v/opencpm" alt="opencpm on npm"></a></p>

OpenCPM is an open-source CPM (critical path method) scheduling engine for AI agents and apps. It calculates early and late dates, float and the critical path, with dates that match Primavera P6 to the minute, and it reads and writes P6 XML.

You write activities, logic and calendars in plain text files, and the compiler does the CPM math, the way P6 does when you schedule a project. The docs are at [opencpm.dev](https://opencpm.dev).

- **Agents can write it.** [`LANGUAGE.md`](LANGUAGE.md) teaches the syntax to an AI agent, and `opencpm check` hands each problem back by file and line.
- **It runs anywhere.** `npm install opencpm` gives you a typed library and the `opencpm` command. The library is one file, `opencpm.mjs`, that runs in Node or a browser page with no server and no P6 login, so it can be the engine inside your own app.
- **P6 is the answer key.** The compiler is tested against the dates P6 itself calculated in real project exports.
- **Every change is a diff.** A schedule update reads line by line in git, and you can see who moved what and when.

## A schedule

A project is a folder of `.cpm` files. Folders and file names are yours to organize; the first word of each file says what it holds.

`project.cpm`

```cpm
project "Clinic Addition"
    id CLINIC
    start 2027-01-04
    data-date 2027-01-04
    calendar 5day
    out-of-sequence progress-override
```

`calendars/5day.cpm`

```cpm
calendar 5day "Standard 5-Day"
    hours-per-day 8
    mon-fri 07:00-11:00 12:00-16:00
    holiday 2027-01-18 "MLK Day"
```

`codes/Trade.cpm`

```cpm
code Trade
    value CON "Concrete" sort-order 10
    value PLM "Plumbing" sort-order 20
```

`foundations.cpm`

```cpm
M1000 "Notice to Proceed" milestone start

wbs FDN "Foundations"

A1010 "Excavate Footings" 4d
    preds M1000 FS

A1020 "Form and Pour Footings" 6d
    preds A1010 SS+2d
    codes Trade=CON

A1030 "Underground Plumbing" 5d
    preds A1010 FS
    codes Trade=PLM

A1040 "Pour Slab on Grade" 3d
    preds A1020 FS, A1030 FS
    codes Trade=CON

M1090 "Foundations Complete" milestone finish
    preds A1040 FS
```

## Run it

Save the four files above in a folder named `clinic` and run:

```sh
npx opencpm check clinic
```

```text
foundations.cpm:1 C0605 M1000 has no predecessors
foundations.cpm:20 C0606 M1090 has no successors
Finish: 2027-01-20 16:00
Activities: 6
Critical path:
  ID     Start             Finish            Total Float
  M1000  2027-01-04 07:00  2027-01-04 07:00  0d
  A1010  2027-01-04 07:00  2027-01-07 16:00  0d
  A1030  2027-01-08 07:00  2027-01-14 16:00  0d
  A1040  2027-01-15 07:00  2027-01-20 16:00  0d
  M1090  2027-01-20 16:00  2027-01-20 16:00  0d
```

The open ends are warnings, the same ones P6 lists in its schedule log. A logic loop is an error, and the schedule doesn't calculate until it's fixed.

`npx opencpm schedule clinic` writes the full result as JSON: every activity's early and late dates, total and free float, whether it's critical, its durations, and what drives it. [`examples/clinic/calculated.json`](examples/clinic/calculated.json) is the clinic's.

The command needs Node 22.18 or later on the 22 line, or Node 24.2 or later. To use OpenCPM inside your own code, the package's [guide for coding agents](packages/opencpm/README.md) shows how to read a folder, calculate it, and import and export P6 XML.

## Import a P6 schedule

1. In P6 Professional (File > Export) or Primavera Cloud, export one project as P6 XML. The import takes one project per file.
2. Turn the XML into `.cpm` files in a new or empty folder:

   ```sh
   npx opencpm import p6-xml tower.xml tower
   ```

   The command lists what it didn't bring in, counted in P6 fields, and what it changed on the way in, such as a Resource Dependent activity that is now Task Dependent. [`docs/limitations.md`](docs/limitations.md) lists the P6 XML data the reader drops.
3. Calculate the imported schedule:

   ```sh
   npx opencpm check tower
   ```

   OpenCPM calculates Progress Override and Retained Logic. A schedule set to Actual Dates imports, but `check` shows no dates. To calculate it now, change the `out-of-sequence` line in `project.cpm` to `retained-logic` or `progress-override`. That setting changes dates only where activities were progressed out of sequence. The import's report lists anything else that can make the dates differ from P6's, such as a Resource Dependent activity that is now Task Dependent.

To take the schedule back to P6, save it as a P6 XML file:

```sh
npx opencpm export p6-xml tower > tower-out.xml
```

Then import `tower-out.xml` in P6 Professional (File > Import) or Primavera Cloud. The file carries the WBS, activities, logic, calendars and progress. P6 calculates its own dates when you schedule the project.

## How it works

```text
.cpm text  →  parse  →  Schedule  →  calculate  →  dates, float, critical path (JSON)
```

The text holds only what a scheduler decides: activities, durations, logic, calendars, constraints, progress. Computed dates never go back into the text. Viewers and reports read the calculated JSON. The P6 XML export reads the schedule itself, because P6 calculates its own dates. P6 Professional ignores the schedule options in an imported file and keeps its own. The export warns about each option P6 won't keep, so you can set it again in Schedule Options.

## Checked against P6

The tests load 13 real P6 exports, anonymized, and compare OpenCPM's early and late dates with the ones P6 stored. All 41,060 compared dates in 12 of them match P6 to the minute. The 13th is left out because its logic appears to have changed after P6 last scheduled it. Activities OpenCPM doesn't schedule yet, such as resource dependent ones, are held to P6's dates and left out of that count. So are eight whose stored dates no longer fit the file. [`docs/limitations.md`](docs/limitations.md) lists the language features not in OpenCPM yet and the P6 XML data the reader drops.

## Status

Pre-release, version 0.x, with no stability promise yet. The language, the compiler, the command line, and P6 XML import and export work. XER is planned.

## Working on OpenCPM

The repository needs Node 24 and pnpm. Install with `pnpm install` and run the tests with `pnpm test`.

| Package | Job |
|---|---|
| `@opencpm/lang` | The language: what a schedule may hold, the parser, the CPM compiler, and `writeProject`, which writes a schedule back as text |
| `opencpm` | The one package on npm: the library and the `opencpm` command (`check`, `schedule`, `import p6-xml`, `export p6-xml`, `--version`), built into one file with no imports |
| `@opencpm/p6-xml` | P6 XML import and export, and the comparison with the dates stored in the file |

## Author

Made by Daniel Soliman, a construction scheduler. Sister project of [Loft](https://loft.build), text-first building design.

## License

Copyright 2026 Daniel Soliman. Licensed under the [Apache License, Version 2.0](LICENSE).
