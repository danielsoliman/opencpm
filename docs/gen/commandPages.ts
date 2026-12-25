import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { COMMANDS, usageLine, type CommandName } from "opencpm/commands";
import { copied, frontMatter, own, type Part } from "./parts.ts";
import { runOpencpm, STREAM_TITLES, withRunFolder, type Run } from "./run.ts";

export type Example = { readonly args: readonly string[]; readonly savesTo?: string };

export const EXAMPLES = {
  check: { args: ["check", "clinic"] },
  schedule: { args: ["schedule", "clinic"] },
  "import p6-xml": { args: ["import", "p6-xml", "clinic.xml", "clinic-from-p6"] },
  "export p6-xml": { args: ["export", "p6-xml", "clinic"], savesTo: "clinic.xml" },
  "--version": { args: ["--version"] },
} satisfies Record<CommandName, Example>;

const COLLAPSE_OVER = 30;

const exampleOf = (name: CommandName): Example => EXAMPLES[name];

export const commandPagePath = (name: CommandName) => `commands/${name.replace(/^-+/, "").replaceAll(" ", "-")}.mdx`;

export const exampleLine = (example: Example) => ["npx opencpm", ...example.args, ...(example.savesTo === undefined ? [] : [">", example.savesTo])].join(" ");

const sentence = (summary: string) => `${summary.charAt(0).toUpperCase()}${summary.slice(1)}.`;

function runExamples(): ReadonlyMap<CommandName, Run> {
  const saving = COMMANDS.filter((entry) => exampleOf(entry.name).savesTo !== undefined);
  const rest = COMMANDS.filter((entry) => exampleOf(entry.name).savesTo === undefined);
  return withRunFolder((folder) => {
    const runs = new Map<CommandName, Run>();
    for (const { name } of [...saving, ...rest]) {
      const example = exampleOf(name);
      const run = runOpencpm(example.args, folder);
      if (example.savesTo !== undefined) writeFileSync(join(folder, example.savesTo), run.stdout);
      runs.set(name, run);
    }
    return runs;
  });
}

function streamBlock(title: string, text: string): Part[] {
  const shown = text === "" ? [own("(nothing)\n")] : [copied(text.endsWith("\n") ? text : `${text}\n`)];
  const block = [own(`\`\`\`text ${title}\n`), ...shown, own("```\n")];
  const lines = text.split("\n").length - 1;
  return lines > COLLAPSE_OVER ? [own(`<Accordion title="${title}, ${lines} lines">\n\n`), ...block, own("\n</Accordion>\n")] : block;
}

function commandPage(entry: (typeof COMMANDS)[number], run: Run): Part[] {
  const example = exampleOf(entry.name);
  return [
    ...frontMatter(copied(`opencpm ${entry.name}`), copied(sentence(entry.summary))),
    own("\n## Usage\n\n```text\n"),
    copied(usageLine(entry)),
    own("\n```\n\n## Example\n\nEvery example runs in the folder that holds `clinic`, the clinic schedule from the Quickstart.\n\n```bash\n"),
    copied(exampleLine(example)),
    own("\n```\n"),
    ...(example.savesTo === undefined
      ? []
      : [own(`\nThe \`> ${example.savesTo}\` at the end saves the output in \`${example.savesTo}\`, the file the import example reads. It's shown in full below.\n`)]),
    own(
      `\n## What it prints\n\n**${STREAM_TITLES.output}** is what the command prints to standard output: the result, to read on screen or save in a file. **${STREAM_TITLES.messages}** is what it prints to standard error: warnings and errors, kept apart so they never end up in a saved file.\n\n`,
    ),
    ...streamBlock(STREAM_TITLES.output, run.stdout),
    own("\n"),
    ...streamBlock(STREAM_TITLES.messages, run.stderr),
    own(
      `\n## Exit code\n\n\`${run.status}\`. The exit code is the number the command hands back when it ends, for a script or another program to check: \`0\` means it worked, \`1\` that it stopped on an error in the schedule or a file, \`2\` that the command was typed wrong or the schedule folder doesn't exist, \`3\` that OpenCPM itself broke and the schedule isn't the cause.\n`,
    ),
  ];
}

export function commandPages(): Record<string, readonly Part[]> {
  const runs = runExamples();
  return Object.fromEntries(
    COMMANDS.map((entry) => {
      const run = runs.get(entry.name);
      if (!run) throw new Error(`No example run for ${entry.name}`);
      return [commandPagePath(entry.name), commandPage(entry, run)];
    }),
  );
}
