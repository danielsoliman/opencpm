import { compile, parseProject, VERSION, type Diagnostic } from "@opencpm/lang";
import { nodeModules } from "./node.ts";
import { runExportP6Xml, runImportP6Xml } from "./p6Xml.ts";
import { readProjectFolder } from "./readProjectFolder.ts";
import { checkReport, diagnosticLine } from "./report.ts";

const USAGE = `Usage:
  opencpm check <folder>     check the schedule: diagnostics, finish, activity count and critical path
  opencpm compile <folder>   OpenCPM's F9: the compiled JSON to standard output, diagnostics to standard error
  opencpm import p6-xml <file> <folder>
                             turn a P6 XML file into .cpm files in a new or empty folder, and list what didn't come in
  opencpm export p6-xml <folder>
                             the schedule as a P6 XML file to standard output, for P6 to import and calculate
  opencpm --version          the version of this file
`;

const COMMANDS = ["check", "compile"] as const;
type Command = (typeof COMMANDS)[number];

const isCommand = (word: string | undefined): word is Command => COMMANDS.some((command) => command === word);
const isError = (diagnostic: Diagnostic) => diagnostic.severity === undefined;
const linesOf = (lines: readonly string[]) => lines.map((line) => `${line}\n`).join("");

function failWith(command: Command, diagnostics: readonly Diagnostic[]): number {
  (command === "check" ? process.stdout : process.stderr).write(linesOf(diagnostics.map(diagnosticLine)));
  return 1;
}

function run(command: Command, folder: string): number {
  const { schedule, diagnostics } = parseProject(readProjectFolder(folder));
  if (!schedule) return failWith(command, diagnostics);
  const compiled = compile(schedule);
  if (compiled.diagnostics.some(isError)) return failWith(command, compiled.diagnostics);
  if (command === "check") {
    process.stdout.write(linesOf(checkReport(schedule, compiled)));
  } else {
    process.stderr.write(linesOf(compiled.diagnostics.map(diagnosticLine)));
    process.stdout.write(`${JSON.stringify(compiled, null, 2)}\n`);
  }
  return 0;
}

function usage(): number {
  process.stderr.write(USAGE);
  return 2;
}

function notAFolder(folder: string): boolean {
  if (nodeModules("opencpm").fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory()) return false;
  process.stderr.write(`opencpm: ${folder} is not a folder\n`);
  return true;
}

function printVersion(): number {
  process.stdout.write(`${VERSION}\n`);
  return 0;
}

export function main(args: string[]): number {
  if (args[0] === "--version") return args.length === 1 ? printVersion() : usage();
  if (args[0] === "import") {
    const [, format, file, folder, ...rest] = args;
    return format === "p6-xml" && file && folder && rest.length === 0 ? runImportP6Xml(file, folder) : usage();
  }
  if (args[0] === "export") {
    const [, format, folder, ...rest] = args;
    if (format !== "p6-xml" || !folder || rest.length > 0) return usage();
    return notAFolder(folder) ? 2 : runExportP6Xml(folder);
  }
  const [command, folder, ...rest] = args;
  if (!isCommand(command) || folder === undefined || rest.length > 0) return usage();
  return notAFolder(folder) ? 2 : run(command, folder);
}
