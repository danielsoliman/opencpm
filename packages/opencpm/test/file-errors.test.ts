import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after, describe, test } from "node:test";

const MAIN = join(import.meta.dirname, "../src/index.ts");
const CLINIC = join(import.meta.dirname, "../../../examples/clinic");
const CLINIC_XML = join(import.meta.dirname, "../../p6-xml/test/clinic-from-p6.xml");

const scratch = join(import.meta.dirname, "../../../.scratch/opencpm-file-errors-test");
rmSync(scratch, { recursive: true, force: true });
mkdirSync(scratch, { recursive: true });
after(() => rmSync(scratch, { recursive: true, force: true }));

function run(command: string, args: readonly string[]) {
  const { status, stdout, stderr } = spawnSync(command, args, { encoding: "utf8" });
  return { status, stdout, stderr };
}

const opencpm = (...args: string[]) => run(process.execPath, [MAIN, ...args]);

const oneLine = (line: string) => ({ status: 1, stdout: "", stderr: `opencpm: ${line}\n` });

function whileLocked<T>(path: string, mode: number, work: () => T): T {
  chmodSync(path, mode);
  try {
    return work();
  } finally {
    chmodSync(path, 0o755);
  }
}

function clinicCopy(name: string): string {
  const folder = join(scratch, name);
  cpSync(CLINIC, folder, { recursive: true });
  return folder;
}

const FOLDER_COMMANDS = [["check"], ["schedule"], ["export", "p6-xml"]] as const;

describe("a schedule folder that can't be read", () => {
  for (const command of FOLDER_COMMANDS) {
    const name = command.join(" ");
    const slug = command.join("-");

    test(`${name} names the .cpm file it has no permission to read`, () => {
      const folder = clinicCopy(`${slug}-file`);
      const locked = join(folder, "project.cpm");
      assert.deepEqual(whileLocked(locked, 0o000, () => opencpm(...command, folder)), oneLine(`${locked} can't be read: permission denied`));
    });

    test(`${name} names the folder it can't list`, () => {
      const folder = clinicCopy(`${slug}-folder`);
      assert.deepEqual(whileLocked(folder, 0o000, () => opencpm(...command, folder)), oneLine(`${folder} can't be read: permission denied`));
    });

    test(`${name} names the folder it can't reach inside a locked one`, () => {
      const outer = join(scratch, `${slug}-outer`);
      const folder = clinicCopy(`${slug}-outer/clinic`);
      assert.deepEqual(whileLocked(outer, 0o000, () => opencpm(...command, folder)), oneLine(`${folder} can't be read: permission denied`));
    });
  }
});

describe("an import that can't write", () => {
  test("into a read-only folder names what it couldn't make", () => {
    const folder = join(scratch, "read-only");
    mkdirSync(folder);
    const { status, stdout, stderr } = whileLocked(folder, 0o555, () => opencpm("import", "p6-xml", CLINIC_XML, folder));
    assert.deepEqual({ status, stdout }, { status: 1, stdout: "" });
    assert.ok(stderr.startsWith(`opencpm: ${folder}/`), stderr);
    assert.match(stderr, /^opencpm: [^\n]+ can't be written: permission denied\n$/);
    assert.deepEqual(readdirSync(folder), []);
  });

  test("into a folder it can't list says the folder can't be read", () => {
    const folder = join(scratch, "unlisted");
    mkdirSync(folder);
    assert.deepEqual(
      whileLocked(folder, 0o000, () => opencpm("import", "p6-xml", CLINIC_XML, folder)),
      oneLine(`${folder} can't be read: permission denied`),
    );
  });

  test("past a file-size limit names the .cpm file, which Node's error doesn't", () => {
    const folder = join(scratch, "no-room");
    const { status, stdout, stderr } = run("sh", ["-c", 'ulimit -f 0; exec "$@"', "sh", process.execPath, MAIN, "import", "p6-xml", CLINIC_XML, folder]);
    assert.deepEqual({ status, stdout }, { status: 1, stdout: "" });
    assert.ok(stderr.startsWith(`opencpm: ${folder}/`), stderr);
    assert.match(stderr, /^opencpm: [^\n]+\.cpm can't be written: file too large\n$/);
  });
});

describe("a P6 file that can't be read", () => {
  const folder = join(scratch, "never-made");

  test("because it's a folder gets one line", () => {
    assert.deepEqual(opencpm("import", "p6-xml", CLINIC, folder), oneLine(`${CLINIC} can't be imported: illegal operation on a directory`));
  });

  test("because it's missing still says there's no such file", () => {
    const missing = join(scratch, "missing.xml");
    assert.deepEqual(opencpm("import", "p6-xml", missing, folder), oneLine(`${missing} can't be imported: there's no such file`));
  });

  test("for a reason Node doesn't mark as a file error gets one line with that reason", () => {
    const failsToRead = `import fs from "node:fs"; const real = fs.readFileSync; fs.readFileSync = (path, ...rest) => { if (path === ${JSON.stringify(CLINIC_XML)}) throw new Error("the text is too long"); return real(path, ...rest); };`;
    const preload = `data:text/javascript,${encodeURIComponent(failsToRead)}`;
    assert.deepEqual(run(process.execPath, ["--import", preload, MAIN, "import", "p6-xml", CLINIC_XML, folder]), oneLine(`${CLINIC_XML} can't be imported: the text is too long`));
  });
});
