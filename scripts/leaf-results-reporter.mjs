export default async function* leafResults(events) {
  for await (const { type, data } of events) {
    if (type !== "test:pass" && type !== "test:fail") continue;
    if (data.details.type === "suite" || data.details.error?.failureType === "subtestsFailed") continue;
    const ran = data.skip === undefined && data.todo === undefined;
    yield `${JSON.stringify({ name: data.name, outcome: ran ? type.slice("test:".length) : "skip" })}\n`;
  }
}
