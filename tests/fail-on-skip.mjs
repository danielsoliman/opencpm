const reporter = (target) => `--test-reporter=${target} --test-reporter-destination=stdout`;

export const testEnv = (env) =>
  env.CI ? { ...env, NODE_OPTIONS: [env.NODE_OPTIONS, reporter("spec"), reporter(import.meta.url)].filter(Boolean).join(" ") } : env;

export default async function* failOnSkip(events) {
  for await (const { type, data } of events) {
    if (type !== "test:pass" && type !== "test:fail") continue;
    const reason = data.skip ?? data.todo;
    if (reason === undefined) continue;
    process.exitCode = 1;
    yield `✖ skipped, and CI allows no skipped test: ${data.name} (${data.file}): ${reason}\n`;
  }
}
