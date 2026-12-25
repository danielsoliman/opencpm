import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { testEnv } from "./fail-on-skip.mjs";

const REPO = join(import.meta.dirname, "..");
const { values: { shard }, positionals: parts } = parseArgs({ allowPositionals: true, options: { shard: { type: "string" } } });
if (shard !== undefined && (parts.length !== 1 || parts[0] === "repo")) throw new Error("--shard splits one package's test files: pnpm test ./packages/p6-xml --shard=1/2");

const env = { NODE_COMPILE_CACHE: join(REPO, ".scratch/compile-cache"), ...testEnv(process.env) };
if (shard !== undefined) env.NODE_OPTIONS = `${env.NODE_OPTIONS ?? ""} --test-shard=${shard}`;

function run(command, ...args) {
  const { status, error } = spawnSync(command, args, { cwd: REPO, env, stdio: "inherit" });
  if (error) throw error;
  if (status !== 0) process.exit(status ?? 1);
}

const packages = parts.filter((part) => part !== "repo");
if (parts.length === 0 || parts.includes("repo")) run("node", "--test", "tests/**/*.test.mjs");
if (parts.length === 0) run("pnpm", "-r", "--no-sort", "test");
if (packages.length > 0) run("pnpm", ...packages.flatMap((name) => ["--filter", name]), "--fail-if-no-match", "test");
