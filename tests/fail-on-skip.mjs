import { isForkPullRequest } from "../scripts/fork-pull-request.mjs";

const MISSING_PRIVATE_FILE = /^no (?:forbidden-words list at .+; set OPENCPM_FORBIDDEN_WORDS|P6 schema at .+; set OPENCPM_P6_SCHEMA) to its path$/;

const reporter = (target) => `--test-reporter=${target} --test-reporter-destination=stdout`;

export function testEnv(env) {
  if (!env.CI) return env;
  const { NODE_OPTIONS = "" } = env;
  const output = NODE_OPTIONS.includes("--test-reporter=") ? NODE_OPTIONS : `${NODE_OPTIONS} ${reporter("spec")}`;
  return { ...env, NODE_OPTIONS: `${output} ${reporter(import.meta.url)}`.trim() };
}

export default async function* failOnSkip(events) {
  const fromFork = isForkPullRequest(process.env);
  for await (const { type, data } of events) {
    if (type !== "test:pass" && type !== "test:fail") continue;
    const reason = data.skip ?? data.todo;
    if (reason === undefined) continue;
    if (fromFork && MISSING_PRIVATE_FILE.test(data.skip)) continue;
    process.exitCode = 1;
    yield `✖ skipped, and CI allows no skipped test: ${data.name} (${data.file}): ${reason}\n`;
  }
}
