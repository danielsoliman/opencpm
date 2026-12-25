import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const REPO = join(import.meta.dirname, "..");
const WORKFLOW = readFileSync(join(REPO, ".github/workflows/test.yml"), "utf8");
const STEP = "- name: Release the next version, uncommitted\n";

const job = WORKFLOW.split(/\n(?= {2}\S+:\n)/).find((block) => block.startsWith("  release-state:\n")) ?? "";
const stepLines = job.slice(job.indexOf(STEP) + STEP.length).split("\n").slice(1);
const step = stepLines
  .slice(0, stepLines.findIndex((line) => !line.startsWith(" ".repeat(10))))
  .map((line) => line.slice(10))
  .join("\n");

describe("CI runs the suite in a release PR's state", () => {
  test("on every pull request, the release-state job releases the next version, then runs pnpm test on each part", () => {
    assert.match(WORKFLOW, /^on:\n {2}pull_request:\n/m);
    assert.ok(job.includes(STEP), "test.yml has no release-state job with the release step");
    assert.ok(job.indexOf(STEP) < job.indexOf("- run: pnpm test ${{ matrix.part }}\n"));
    assert.match(job, /fetch-depth: 0\n/);
    assert.match(job, /write-private-file\.mjs FORBIDDEN_WORDS\n/);
  });

  const scratch = join(REPO, ".scratch");
  mkdirSync(scratch, { recursive: true });

  function runStep({ version, accepts }) {
    const dir = mkdtempSync(join(scratch, "release-state-"));
    try {
      const git = (...args) => execFileSync("git", args, { cwd: dir, stdio: "ignore", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });
      git("init", "-q");
      mkdirSync(join(dir, "packages/lang/src"), { recursive: true });
      writeFileSync(join(dir, "packages/lang/src/version.ts"), `export const VERSION: string = "${version}";\n`);
      git("add", ".");
      git("-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-qm", "release");
      git("tag", "v0.3.1");
      mkdirSync(join(dir, "bin"));
      writeFileSync(join(dir, "bin/pnpm"), `#!/bin/sh\necho "$*" >> calls\ncase " $ACCEPTS " in *" $2 "*) exit 0;; esac\nexit 1\n`);
      chmodSync(join(dir, "bin/pnpm"), 0o755);
      const { status } = spawnSync("bash", ["-e", "-c", step], { cwd: dir, env: { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}`, ACCEPTS: accepts.join(" ") } });
      const calls = existsSync(join(dir, "calls")) ? readFileSync(join(dir, "calls"), "utf8").trimEnd().split("\n") : [];
      return { status, calls };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  test("releases the next patch when pnpm release takes it", () => {
    assert.deepEqual(runStep({ version: "0.3.1", accepts: ["0.3.2"] }), { status: 0, calls: ["release 0.3.2"] });
  });

  test("moves to the next minor when the changes are too big for a patch", () => {
    assert.deepEqual(runStep({ version: "0.3.1", accepts: ["0.4.0"] }), { status: 0, calls: ["release 0.3.2", "release 0.4.0"] });
  });

  test("on a release PR, VERSION is already above the tag and nothing is released", () => {
    assert.deepEqual(runStep({ version: "0.3.2", accepts: [] }), { status: 0, calls: [] });
  });

  test("fails when pnpm release refuses every next version", () => {
    assert.deepEqual(runStep({ version: "0.3.1", accepts: [] }), { status: 1, calls: ["release 0.3.2", "release 0.4.0", "release 1.0.0"] });
  });
});
