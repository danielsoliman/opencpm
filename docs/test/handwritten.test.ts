import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, test } from "node:test";
import { readProjectFolder } from "opencpm";
import { NODE_RANGE_IN_WORDS } from "opencpm/node-range";
import { REPO } from "../gen/pages.ts";
import { bashLines, commandsOf, cpmBlockCount, HANDWRITTEN, readPage, runInOrder, shownFiles } from "./samples.ts";

const CLINIC = readProjectFolder(join(REPO, "examples/clinic"));
const INSTALL = "npm install opencpm";

const linksTo = (page: string, path: string) => page.includes(`](${path})`);

for (const path of HANDWRITTEN) {
  describe(path, () => {
    const page = readPage(path);
    const commands = commandsOf(page);

    test("every cpm block is labeled with a clinic file and equals it", () => {
      const files = shownFiles(page);
      assert.equal(files.length, cpmBlockCount(page));
      for (const file of files) assert.deepEqual(file, CLINIC.find((clinicFile) => clinicFile.path === file.path), file.path);
    });

    test("every command line starts npx opencpm", () => {
      for (const line of bashLines(page)) assert.ok(line === INSTALL || line.startsWith("npx opencpm "), line);
    });

    test("every command exits 0 and prints what the page shows", () => {
      const runs = runInOrder(commands);
      commands.forEach((command, index) => {
        const run = runs[index];
        assert.ok(run, command.line);
        assert.equal(run.status, 0, `${command.line}\n${run.stderr}`);
        if (command.shown.output !== undefined) assert.equal(command.shown.output, run.stdout, command.line);
        if (command.shown.messages !== undefined) assert.equal(command.shown.messages, run.stderr, command.line);
      });
    });
  });
}

const linesOf = (page: string) => commandsOf(page).map((command) => command.line);

describe("the landing page", () => {
  const landing = readPage("index.mdx");

  test("shows foundations.cpm beside check's output", () => {
    assert.deepEqual(
      shownFiles(landing).map((file) => file.path),
      ["foundations.cpm"],
    );
    const [check] = commandsOf(landing);
    assert.equal(check?.line, "npx opencpm check clinic");
    assert.notEqual(check?.shown.output, undefined);
  });

  test("shows the install line and links the Quickstart, the reference and llms.txt", () => {
    assert.ok(bashLines(landing).includes(INSTALL));
    for (const path of ["/quickstart", "/language", "/library", "/llms.txt"]) assert.ok(linksTo(landing, path), path);
  });

  test("has a line for AI agents naming /language and /library", () => {
    assert.ok(landing.split("\n").some((line) => linksTo(line, "/language") && linksTo(line, "/library") && line.includes("`.cpm`")));
  });
});

describe("the Quickstart", () => {
  const quickstart = readPage("quickstart.mdx");

  test("shows every clinic file", () => {
    assert.deepEqual(shownFiles(quickstart), CLINIC);
  });

  test("installs with npm and names the Node versions the package supports", () => {
    assert.ok(bashLines(quickstart).includes(INSTALL));
    assert.ok(quickstart.includes(NODE_RANGE_IN_WORDS));
  });

  test("checks the clinic with its output, then schedules it and links the schedule page", () => {
    assert.deepEqual(linesOf(quickstart), ["npx opencpm check clinic", "npx opencpm schedule clinic"]);
    const [check, schedule] = commandsOf(quickstart);
    assert.notEqual(check?.shown.output, undefined);
    assert.deepEqual(schedule?.shown, {});
    assert.ok(linksTo(quickstart, "/commands/schedule"));
  });
});

describe("Importing from P6", () => {
  const importing = readPage("importing-from-p6.mdx");

  test("imports the clinic's P6 export, checks it and exports it back", () => {
    assert.deepEqual(linesOf(importing), [
      "npx opencpm import p6-xml clinic-p6.xml clinic-from-p6",
      "npx opencpm check clinic-from-p6",
      "npx opencpm export p6-xml clinic-from-p6 > clinic.xml",
    ]);
  });

  test("shows every output, the export folded with its two C1002 lines", () => {
    const [imported, checked, exported] = commandsOf(importing);
    assert.notEqual(imported?.shown.output, undefined);
    assert.notEqual(checked?.shown.output, undefined);
    assert.match(importing, /<Accordion title="[^"]+">\n\n```text Output\n<\?xml/);
    assert.equal(exported?.shown.messages?.match(/ C1002 /g)?.length, 2);
  });

  test("links the import page and Limitations", () => {
    assert.ok(linksTo(importing, "/commands/import-p6-xml"));
    assert.ok(linksTo(importing, "/limitations"));
  });
});
