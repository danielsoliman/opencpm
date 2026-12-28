import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DOCS } from "../gen/generate.ts";
import { REPO } from "../gen/pages.ts";
import { run, STREAM_TITLES, withRunFolder, type Program, type Run } from "../gen/run.ts";

export const HANDWRITTEN = [
  "index.mdx",
  "quickstart.mdx",
  "update-with-field-dates.mdx",
  "ai-scheduling-without-opencpm.mdx",
  "importing-from-p6.mdx",
  "checking-against-p6.mdx",
  "read-p6-xml-in-javascript.mdx",
  "critical-path-in-javascript.mdx",
] as const;
export type Handwritten = (typeof HANDWRITTEN)[number];

export const readPage = (path: Handwritten) => readFileSync(join(DOCS, path), "utf8");

type Block = { readonly file: string | undefined; readonly lang: string; readonly title: string; readonly body: string };
type Stream = keyof typeof STREAM_TITLES;

export type ShownFile = { readonly path: string; readonly source: string };
export type Command = {
  readonly line: string;
  readonly program: Program;
  readonly args: readonly string[];
  readonly saved: readonly ShownFile[];
  readonly shown: Partial<Record<Stream, string>>;
};

const FENCE = /^(?:`([^`\n]+\.cpm)`\n\n)?```(\S*)(?: (.*))?\n([\s\S]*?)^```$/gm;
const PROGRAMS = [
  { program: "opencpm", typed: "npx opencpm " },
  { program: "node", typed: "node " },
] as const satisfies readonly { program: Program; typed: string }[];
const TSC = join(REPO, "node_modules/.bin/tsc");
const SAVED_EXPORT = /^(npx opencpm export p6-xml \S+) > clinic\.xml$/;
const NOTHING = "(nothing)\n";

const blocksOf = (page: string): Block[] => [...page.matchAll(FENCE)].map(([, file, lang = "", title = "", body = ""]) => ({ file, lang, title, body }));

export const proseOf = (page: string) => page.replace(FENCE, "");

export const cpmBlockCount = (page: string) => blocksOf(page).filter((block) => block.lang === "cpm").length;

const fileIn = ({ file, lang, body }: Block): ShownFile[] => (lang === "cpm" && file !== undefined ? [{ path: file, source: body }] : []);

const everyShowing = (page: string) => blocksOf(page).flatMap(fileIn);
const isFirstShowing = (file: ShownFile, index: number, files: readonly ShownFile[]) => files.findIndex(({ path }) => path === file.path) === index;

export const shownFiles = (page: string): ShownFile[] =>
  everyShowing(page)
    .filter(isFirstShowing)
    .sort((a, b) => (a.path < b.path ? -1 : 1));

export const updatedFiles = (page: string): ShownFile[] => everyShowing(page).filter((...showing) => !isFirstShowing(...showing));

export const scriptBlockCount = (page: string) => blocksOf(page).filter((block) => block.lang === "js").length;

export const shownScripts = (page: string): ShownFile[] =>
  blocksOf(page)
    .filter((block) => block.lang === "js" && /^[\w-]+\.mjs$/.test(block.title))
    .map(({ title, body }) => ({ path: title, source: body }));

export const bashLines = (page: string) => blocksOf(page).filter((block) => block.lang === "bash").map((block) => block.body.trimEnd());

function commandLine(line: string): string {
  if (line.includes("\n")) throw new Error(`a bash block holds one line: ${line}`);
  if (line.includes("|")) throw new Error(`a command can't use |: ${line}`);
  if (!line.includes(">")) return line;
  const saved = SAVED_EXPORT.exec(line);
  if (!saved?.[1]) throw new Error(`only export p6-xml may save with > clinic.xml: ${line}`);
  return saved[1];
}

const streamOf = (title: string): Stream | undefined =>
  title === STREAM_TITLES.output ? "output" : title === STREAM_TITLES.messages ? "messages" : undefined;

export function commandsOf(page: string): Command[] {
  const commands: Command[] = [];
  let expecting: readonly Stream[] = [];
  let saved: ShownFile[] = [];
  for (const block of blocksOf(page)) {
    const stream = block.lang === "text" ? streamOf(block.title) : undefined;
    if (stream) {
      const command = commands.at(-1);
      if (!command || !expecting.includes(stream)) throw new Error(`a ${block.title} block must follow its command, Output before Messages`);
      command.shown[stream] = block.body === NOTHING ? "" : block.body;
      expecting = stream === "output" ? ["messages"] : [];
      continue;
    }
    expecting = [];
    saved.push(...fileIn(block));
    const line = block.body.trimEnd();
    const typed = block.lang === "bash" ? PROGRAMS.find((entry) => line.startsWith(entry.typed)) : undefined;
    if (!typed) continue;
    commands.push({ line, program: typed.program, args: commandLine(line).slice(typed.typed.length).split(" "), saved, shown: {} });
    saved = [];
    expecting = ["output", "messages"];
  }
  return commands;
}

export const runInOrder = (commands: readonly Command[], scripts: readonly ShownFile[]): Run[] =>
  withRunFolder((folder) => {
    for (const { path, source } of scripts) writeFileSync(join(folder, path), source);
    return commands.map(({ program, args, saved }) => {
      for (const { path, source } of saved) writeFileSync(join(folder, "clinic", path), source);
      return run(program, args, folder);
    });
  });

export const typeCheckAsTypeScript = (scripts: readonly ShownFile[]): Run =>
  withRunFolder((folder) => {
    for (const { path, source } of scripts) writeFileSync(join(folder, path.replace(/\.mjs$/, ".ts")), source);
    writeFileSync(join(folder, "tsconfig.json"), JSON.stringify({ extends: join(DOCS, "tsconfig.json"), include: ["*.ts"] }));
    const { status, stdout, stderr, error } = spawnSync(TSC, ["-p", folder], { encoding: "utf8" });
    if (status === null) throw error ?? new Error("tsc was stopped before it finished");
    return { status, stdout, stderr };
  });
