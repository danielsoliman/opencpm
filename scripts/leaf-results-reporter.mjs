import { relative } from "node:path";

export default async function* leafResults(events) {
  const path = [];
  for await (const { type, data } of events) {
    if (type === "test:start") path.splice(data.nesting, Infinity, data.name);
    if (type !== "test:pass" && type !== "test:fail") continue;
    if (data.details.type === "suite" || data.details.error?.failureType === "subtestsFailed") continue;
    const name = [relative(process.cwd(), data.file ?? ""), ...path.slice(0, data.nesting), data.name].join(" > ");
    const ran = data.skip === undefined && data.todo === undefined;
    yield `${JSON.stringify({ name, outcome: ran ? type.slice("test:".length) : "skip" })}\n`;
  }
}
