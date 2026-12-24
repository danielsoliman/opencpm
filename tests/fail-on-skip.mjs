const reporter = (target) => `--test-reporter=${target} --test-reporter-destination=stdout`;

export function testEnv(env) {
  if (!env.CI) return env;
  const { NODE_OPTIONS = "" } = env;
  const output = NODE_OPTIONS.includes("--test-reporter=") ? NODE_OPTIONS : `${NODE_OPTIONS} ${reporter("spec")}`;
  return { ...env, NODE_OPTIONS: `${output} ${reporter(import.meta.url)}`.trim() };
}

export default async function* failOnSkip(events) {
  for await (const { type, data } of events) {
    if (type !== "test:pass" && type !== "test:fail") continue;
    const reason = data.skip ?? data.todo;
    if (reason === undefined) continue;
    process.exitCode = 1;
    yield `✖ skipped, and CI allows no skipped test: ${data.name} (${data.file}): ${reason}\n`;
  }
}
