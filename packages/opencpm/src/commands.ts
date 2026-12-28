import { calculate, parseProject, VERSION, type Diagnostic } from "@opencpm/lang";
import { usingFiles } from "./fileErrors.ts";
import { nodeModules } from "./node.ts";
import { runExportP6Xml, runImportP6Xml } from "./p6Xml.ts";
import { print, type Output } from "./print.ts";
import { readProjectFolder } from "./readProjectFolder.ts";
import { inRed, passedExpectedFinishBlock } from "./redWarnings.ts";
import { checkReport, diagnosticLine, ordinaryLines } from "./report.ts";

export type ArgumentKind = "file" | "existing-folder" | "new-folder";
export type Argument = { readonly name: string; readonly kind: ArgumentKind };

export type CommandEntry<Name extends string, Args extends readonly Argument[]> = {
  readonly name: Name;
  readonly arguments: Args;
  readonly summary: string;
  readonly run: (arg: (name: Args[number]["name"]) => string) => number;
};

const command = <const Name extends string, const Args extends readonly Argument[]>(entry: CommandEntry<Name, Args>) => ({
  ...entry,
  runWith: (values: readonly string[]) => entry.run((name) => values[entry.arguments.findIndex((argument) => argument.name === name)] ?? ""),
});

const isError = (diagnostic: Diagnostic) => diagnostic.severity === undefined;
const linesOf = (lines: readonly string[]) => lines.map((line) => `${line}\n`).join("");

function failWith(report: "check" | "schedule", diagnostics: readonly Diagnostic[]): number {
  print(report === "check" ? process.stdout : process.stderr, linesOf(diagnostics.map(diagnosticLine)));
  return 1;
}

function calculateFolder(report: "check" | "schedule", folder: string): number {
  const { schedule, diagnostics } = parseProject(usingFiles(folder, "read", () => readProjectFolder(folder)));
  if (!schedule) return failWith(report, diagnostics);
  const calculated = calculate(schedule);
  if (calculated.diagnostics.some(isError)) return failWith(report, calculated.diagnostics);
  const reportTo = (output: Output, lines: readonly string[]) => print(output, linesOf([...inRed(passedExpectedFinishBlock(schedule), output, process.env), ...lines]));
  if (report === "check") {
    reportTo(process.stdout, checkReport(schedule, calculated));
  } else {
    reportTo(process.stderr, ordinaryLines(calculated));
    print(process.stdout, `${JSON.stringify(calculated, null, 2)}\n`);
  }
  return 0;
}

export const COMMANDS = [
  command({
    name: "check",
    arguments: [{ name: "folder", kind: "existing-folder" }],
    summary: "check the schedule: diagnostics, finish, activity count, critical path and expected finishes",
    run: (arg) => calculateFolder("check", arg("folder")),
  }),
  command({
    name: "schedule",
    arguments: [{ name: "folder", kind: "existing-folder" }],
    summary: "OpenCPM's F9: the calculated JSON to standard output, diagnostics to standard error",
    run: (arg) => calculateFolder("schedule", arg("folder")),
  }),
  command({
    name: "import p6-xml",
    arguments: [
      { name: "file", kind: "file" },
      { name: "folder", kind: "new-folder" },
    ],
    summary: "turn a P6 XML file into .cpm files in a new or empty folder, and list what didn't come in",
    run: (arg) => runImportP6Xml({ file: arg("file"), folder: arg("folder") }),
  }),
  command({
    name: "export p6-xml",
    arguments: [{ name: "folder", kind: "existing-folder" }],
    summary: "the schedule as a P6 XML file to standard output, for P6 to import and calculate",
    run: (arg) => runExportP6Xml({ folder: arg("folder") }),
  }),
  command({
    name: "--version",
    arguments: [],
    summary: "the version of this file",
    run: () => {
      print(process.stdout, `${VERSION}\n`);
      return 0;
    },
  }),
] as const;

export type CommandName = (typeof COMMANDS)[number]["name"];

const wordsOf = (entry: { readonly name: string }) => entry.name.split(" ");

export const usageLine = (entry: { readonly name: string; readonly arguments: readonly Argument[] }) =>
  ["opencpm", ...wordsOf(entry), ...entry.arguments.map((argument) => `<${argument.name}>`)].join(" ");

export function helpText(): string {
  const lines = COMMANDS.map((entry) => ({ usage: usageLine(entry), summary: entry.summary }));
  const width = Math.max(...lines.map(({ usage }) => usage.length)) + 3;
  return linesOf(["Usage:", ...lines.map(({ usage, summary }) => `  ${usage.padEnd(width)}${summary}`)]);
}

function refuse(): number {
  print(process.stderr, helpText());
  return 2;
}

const isFolder = (path: string) => usingFiles(path, "read", () => nodeModules("opencpm").fs.statSync(path, { throwIfNoEntry: false })?.isDirectory() === true);

export function runCommand(args: readonly string[]): number {
  const entry = COMMANDS.find((candidate) => wordsOf(candidate).every((word, i) => args[i] === word));
  if (!entry) return refuse();
  const values = args.slice(wordsOf(entry).length);
  const expected: readonly Argument[] = entry.arguments;
  if (values.length !== expected.length || values.includes("")) return refuse();
  const notAFolder = values.find((value, i) => expected[i]?.kind === "existing-folder" && !isFolder(value));
  if (notAFolder !== undefined) {
    print(process.stderr, `opencpm: ${notAFolder} is not a folder\n`);
    return 2;
  }
  return entry.runWith(values);
}
