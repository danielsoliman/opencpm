import { VERSION } from "@opencpm/lang";
import { nodeModules } from "./node.ts";

declare const OPENCPM_ISSUES_URL: string | undefined;

const whereToReport = typeof OPENCPM_ISSUES_URL === "undefined" ? "" : ` at ${OPENCPM_ISSUES_URL}`;

export function crashMessage(error: unknown): string {
  return `opencpm ${VERSION} failed: this is a bug in OpenCPM, not an error in your schedule.
Report it${whereToReport} with the lines below. Remove anything private first.

Node.js ${process.version}
${nodeModules("opencpm").util.inspect(error)}
`;
}
