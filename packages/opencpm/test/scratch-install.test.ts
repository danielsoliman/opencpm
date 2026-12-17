import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, describe, test } from "node:test";
import { z } from "zod";
import { VERSION } from "@opencpm/lang";
import { DIST } from "../scripts/bundle.ts";
import { criticalPathBlock, runFromClinic, typeCheck, writeCheckConfig } from "./helpers/guide.ts";

const folder = join(import.meta.dirname, "../../../.scratch/opencpm-install");
const packOutput = z.tuple([z.object({ filename: z.string() })]);

const run = (command: string, args: string[], cwd: string) => {
  const { status, stdout, stderr } = spawnSync(command, args, { cwd, encoding: "utf8" });
  return { status, stdout, stderr };
};

const registryReachable = run("npm", ["ping"], import.meta.dirname).status === 0;
const offlineSkip = !registryReachable && !process.env.CI ? "the npm registry can't be reached, and zod installs from it" : false;

describe("the packed package, installed in a clean folder", { skip: offlineSkip }, () => {
  before(() => {
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "package.json"), `${JSON.stringify({ private: true, type: "module" })}\n`);
  });
  after(() => rmSync(folder, { recursive: true, force: true }));

  test("npm reaches the registry", () => {
    assert.ok(registryReachable, "npm ping failed");
  });

  test("npm works in the scratch folder, not in the repo", () => {
    const { stdout } = run("npm", ["prefix"], folder);
    assert.equal(stdout.trim(), realpathSync(folder));
  });

  test("npm pack and npm install bring in opencpm and its zod", () => {
    const packed = run("npm", ["pack", "--json", "--pack-destination", folder], DIST);
    assert.equal(packed.status, 0, packed.stderr);
    const [{ filename }] = packOutput.parse(JSON.parse(packed.stdout));
    const installed = run("npm", ["install", "--no-audit", "--no-fund", join(folder, filename)], folder);
    assert.equal(installed.status, 0, installed.stderr);
  });

  test("the changelog is beside the guide in node_modules/opencpm", () => {
    assert.ok(existsSync(join(folder, "node_modules/opencpm/CHANGELOG.md")));
  });

  test("npx opencpm --version prints the version", () => {
    const { status, stdout, stderr } = run("npx", ["--no", "--", "opencpm", "--version"], folder);
    assert.deepEqual({ status, stdout }, { status: 0, stdout: `${VERSION}\n` }, stderr);
  });

  test("opencpm resolves inside the scratch folder", () => {
    const { stdout } = run(process.execPath, ["--input-type=module", "-e", 'console.log(import.meta.resolve("opencpm"))'], folder);
    assert.ok(fileURLToPath(stdout.trim()).startsWith(join(realpathSync(folder), "node_modules/opencpm/")), stdout);
  });

  test("the guide's critical-path script type-checks and runs there", () => {
    const guide = readFileSync(join(folder, "node_modules/opencpm/README.md"), "utf8");
    const script = join(folder, "critical-path.ts");
    writeCheckConfig(folder);
    writeFileSync(script, criticalPathBlock(guide).code);
    const checked = typeCheck(folder);
    assert.equal(checked.status, 0, checked.stdout + checked.stderr);
    const ran = runFromClinic(script);
    assert.equal(ran.status, 0, ran.stderr);
    assert.match(ran.stdout, /^M1090 /m);
  });
});
