import { Readable } from "node:stream";
import { spec as Spec } from "node:test/reporters";

export default async function* quietReporter(events) {
  const failureOutput = [];
  let lastResult;
  for await (const event of events) {
    const { type, data } = event;
    if (type === "test:pass" || type === "test:fail") lastResult = type;
    const fromFailedTest = type === "test:diagnostic" && data.file !== undefined && lastResult === "test:fail";
    if (type === "test:fail" || type === "test:stdout" || type === "test:stderr" || fromFailedTest) failureOutput.push(event);
    if (type === "test:summary" && data.file === undefined) {
      if (!data.success) yield* Readable.from(failureOutput).compose(new Spec());
      const skipped = data.counts.skipped > 0 ? `, ${data.counts.skipped} skipped` : "";
      yield `${data.counts.passed} of ${data.counts.tests} tests passed${skipped} in ${(data.duration_ms / 1000).toFixed(1)}s\n`;
    }
  }
}
