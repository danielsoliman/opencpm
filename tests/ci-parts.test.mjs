import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { globSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const REPO = join(import.meta.dirname, "..");
const WORKFLOW = readFileSync(join(REPO, ".github/workflows/test.yml"), "utf8");
const jobs = WORKFLOW.slice(WORKFLOW.indexOf("\njobs:\n")).split(/\n(?= {2}\S+:\n)/).slice(1);

const packagesWithTests = globSync(["packages/*/package.json", "docs/package.json"], { cwd: REPO })
  .filter((manifest) => JSON.parse(readFileSync(join(REPO, manifest), "utf8")).scripts?.test !== undefined)
  .map((manifest) => `./${dirname(manifest)}`);

function partsOf(jobName) {
  const job = jobs.find((text) => text.startsWith(`  ${jobName}:\n`)) ?? "";
  assert.match(job, /^ {6}- run: pnpm test \$\{\{ matrix\.part \}\}$/m);
  return [...job.matchAll(/^ {10}- (.+)$/gm)].map(([, part]) => part);
}

function shardsByTarget(parts) {
  const shards = {};
  for (const part of parts) {
    const { target, shard = "1/1" } = /^(?<target>.+?)(?: --shard=(?<shard>\S+))?$/.exec(part).groups;
    for (const name of target.split(" ")) (shards[name] ??= []).push(shard);
  }
  return shards;
}

const everyShard = (count) => Array.from({ length: count }, (_, i) => `${i + 1}/${count}`);

describe("CI's parts add up to the whole suite", () => {
  const wholeSuite = [...packagesWithTests, "repo"];
  for (const [jobName, targets] of Object.entries({ test: wholeSuite, "release-state": wholeSuite, "node-22": ["./packages/opencpm"] }))
    test(`${jobName} runs ${targets.join(", ")}, each shard once`, () => {
      const shards = shardsByTarget(partsOf(jobName));
      assert.deepEqual(Object.keys(shards).sort(), [...targets].sort());
      for (const [name, found] of Object.entries(shards)) assert.deepEqual(found.sort(), everyShard(found.length), name);
    });
});

describe("pnpm test --shard", () => {
  for (const parts of [[], ["repo"], ["./packages/lang", "./docs"]])
    test(`refuses to split ${parts.length === 0 ? "the whole suite" : parts.join(" and ")}`, () => {
      const { status, stderr } = spawnSync(process.execPath, ["tests/run.mjs", ...parts, "--shard=1/2"], { cwd: REPO, encoding: "utf8" });
      assert.equal(status, 1);
      assert.match(stderr, /--shard splits one package's test files/);
    });
});
