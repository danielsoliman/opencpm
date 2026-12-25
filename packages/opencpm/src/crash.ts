import { VERSION } from "@opencpm/lang";
import { nodeModules } from "./node.ts";

export function crashMessage(error: unknown): string {
  return `opencpm ${VERSION} failed: this is a bug in OpenCPM, not an error in your schedule.
Report it with the lines below. Remove anything private first.

Node.js ${process.version}
${nodeModules("opencpm").util.inspect(error)}
`;
}
