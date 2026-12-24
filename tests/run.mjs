import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { testEnv } from "./fail-on-skip.mjs";

const env = testEnv(process.env);

function run(command, ...args) {
  const { status, error } = spawnSync(command, args, { cwd: join(import.meta.dirname, ".."), env, stdio: "inherit" });
  if (error) throw error;
  if (status !== 0) process.exit(status ?? 1);
}

const packages = process.argv.slice(2);
if (packages.length === 0) {
  run("node", "--test", "tests/**/*.test.mjs");
  run("pnpm", "-r", "test");
} else {
  run("pnpm", ...packages.flatMap((name) => ["--filter", name]), "--fail-if-no-match", "test");
}
