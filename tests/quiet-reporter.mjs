import { Readable } from "node:stream";
import { spec as Spec } from "node:test/reporters";

const FAILURE_OUTPUT = new Set(["test:fail", "test:diagnostic", "test:stdout", "test:stderr"]);

export default async function* quietReporter(events) {
  const failureOutput = [];
  for await (const event of events) {
    const { type, data } = event;
    if (FAILURE_OUTPUT.has(type) && data.file !== undefined) failureOutput.push(event);
    if (type === "test:summary" && data.file === undefined) {
      if (!data.success) yield* Readable.from(failureOutput).compose(new Spec());
      const skipped = data.counts.skipped > 0 ? `, ${data.counts.skipped} skipped` : "";
      yield `${data.counts.passed} of ${data.counts.tests} tests passed${skipped} in ${(data.duration_ms / 1000).toFixed(1)}s\n`;
    }
  }
}
