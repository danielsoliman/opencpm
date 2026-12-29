import { parseProject, writeProject } from "@opencpm/lang";
import { LIMITATION_ISSUES, importP6Xml, RESOURCE_CALENDARS_ISSUE, summarizeNotRead, exportP6Xml, type ConstraintLeftOut, type ExpectedFinishLeftOut, type P6Read, type RecordedLimitation, type ShortenedName } from "@opencpm/p6-xml";
import { reasonFor, usingFiles } from "./fileErrors.ts";
import { nodeModules } from "./node.ts";
import { print, type Output } from "./print.ts";
import { readProjectFolder } from "./readProjectFolder.ts";
import { expectedFinishesNotUsedBlock, inRed, passedExpectedFinishBlock } from "./redWarnings.ts";
import { diagnosticLine, shown } from "./report.ts";

const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const CHANGES = {
  "resource-dependent": (n) => (n === 1 ? "1 Resource Dependent activity is now Task Dependent" : `${n} Resource Dependent activities are now Task Dependent`),
  "suspend-resume": (n) => (n === 1 ? "1 activity lost its suspend and resume dates" : `${n} activities lost their suspend and resume dates`),
} as const satisfies Record<RecordedLimitation, (n: number) => string>;

const CHANGE_ORDER = ["resource-dependent", "suspend-resume"] as const satisfies readonly (keyof typeof CHANGES)[];

const NAMED = { project: "project", wbs: "WBS", activity: "activity" } as const satisfies Record<ShortenedName["of"], string>;

const shortenedLine = ({ of, id, fullName, keptLength }: ShortenedName) =>
  `  The name of ${NAMED[of]} ${id} cut from ${fullName.length} to ${keptLength} characters, the most P6 Professional holds. In full: ${JSON.stringify(fullName)}`;

const WHY_LEFT_OUT = {
  complete: "it's complete",
  "level-of-effort": "it's a level of effort",
  "as-late-as-possible": "it's As Late As Possible, so P6 ignores the date",
} as const satisfies Record<Exclude<ExpectedFinishLeftOut["reason"], "option-off">, string>;

const leftOutLine = ({ id, date, reason }: ExpectedFinishLeftOut) =>
  reason === "option-off" ? [] : [`  The Expected Finish of ${id}, ${shown(date)}, left out: ${WHY_LEFT_OUT[reason]}`];

const constraintLine = ({ id, constraint, date }: ConstraintLeftOut) =>
  `  The constraint on ${id}, ${constraint}${date === undefined ? "" : ` ${shown(date)}`}, left out: it's a level of effort`;

function importReport(read: P6Read, files: number, folder: string): string[] {
  const { groups, unnamed } = summarizeNotRead(read.notRead);
  const notBroughtIn = [
    ...groups.map(({ group, fields }) => `  ${group.what} (${group.issue ?? "never read"}): ${counted(fields, "field", "fields")}`),
    ...(unnamed.length === 0 ? [] : [`  Not yet tied to an issue: ${unnamed.map(({ path, fields }) => `${path} (${fields})`).join(", ")}`]),
  ];
  const activities = [...read.activities.values()];
  const resourceCalendars = read.resourceCalendars.length;
  const changes = [
    ...CHANGE_ORDER.flatMap((limitation) => {
      const n = activities.filter((activity) => activity.limitations.includes(limitation)).length;
      return n === 0 ? [] : [`  ${CHANGES[limitation](n)} (${LIMITATION_ISSUES[limitation]})`];
    }),
    ...(resourceCalendars === 0 ? [] : [`  ${counted(resourceCalendars, "Resource calendar", "Resource calendars")} not brought in (${RESOURCE_CALENDARS_ISSUE})`]),
    ...read.expectedFinishesLeftOut.flatMap(leftOutLine),
    ...read.constraintsLeftOut.map(constraintLine),
    ...read.shortenedNames.map(shortenedLine),
  ];
  return [
    `Wrote ${counted(files, ".cpm file", ".cpm files")} to ${folder}`,
    ...(notBroughtIn.length === 0 ? [] : ["Not brought in (counted in P6 fields; one activity's planned cost is one field):", ...notBroughtIn]),
    ...(changes.length === 0 ? [] : ["Changed on the way in:", ...changes]),
  ];
}

type Refused = { readonly refused: string };

function readFile(file: string): string | Refused {
  try {
    return nodeModules("opencpm").fs.readFileSync(file, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return { refused: "there's no such file" };
    return { refused: reasonFor(error) };
  }
}

const report = (lines: readonly string[], output: Output) => print(output, lines.map((line) => `${line}\n`).join(""));

function refusalLines(file: string, [first, ...others]: readonly string[]): string[] {
  const refused = `opencpm: ${file} can't be imported`;
  if (others.length === 0) return [`${refused}: ${first}`];
  return [`${refused} (${others.length + 1} problems):`, ...[first, ...others].map((problem) => `  ${problem}`)];
}

export function runImportP6Xml({ file, folder }: { readonly file: string; readonly folder: string }): number {
  const { fs, path } = nodeModules("opencpm");
  const fail = (lines: readonly string[]) => {
    report(lines, process.stderr);
    return 1;
  };
  const existing = usingFiles(folder, "read", () => fs.statSync(folder, { throwIfNoEntry: false }));
  if (existing && !existing.isDirectory()) return fail([`opencpm: ${folder} is not a folder`]);
  if (existing && usingFiles(folder, "read", () => fs.readdirSync(folder)).length > 0) return fail([`opencpm: ${folder} isn't empty. Pick a new or empty folder.`]);

  const xml = readFile(file);
  const result = typeof xml === "string" ? importP6Xml(xml) : xml;
  if ("refused" in result) return fail(refusalLines(file, [result.refused]));
  if (!result.read) return fail(refusalLines(file, result.diagnostics.map(({ message }) => message)));

  const files = writeProject(result.read.schedule);
  for (const written of files) {
    const target = path.join(folder, written.path);
    usingFiles(target, "written", () => {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, written.source);
    });
  }
  const redLines = [...passedExpectedFinishBlock(result.read.schedule), ...expectedFinishesNotUsedBlock(result.read)];
  report([...inRed(redLines, process.stdout, process.env), ...importReport(result.read, files.length, folder)], process.stdout);
  return 0;
}

export function runExportP6Xml({ folder }: { readonly folder: string }): number {
  const { schedule, diagnostics } = parseProject(usingFiles(folder, "read", () => readProjectFolder(folder)));
  report(diagnostics.map(diagnosticLine), process.stderr);
  if (!schedule) return 1;
  const written = exportP6Xml(schedule);
  report(written.diagnostics.map(diagnosticLine), process.stderr);
  print(process.stdout, written.xml);
  return 0;
}
