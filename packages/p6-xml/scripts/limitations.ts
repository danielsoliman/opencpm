import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { committedReports, limitationsMarkdown, LIMITATIONS_FILE } from "../src/limitations.ts";

writeFileSync(LIMITATIONS_FILE, limitationsMarkdown(committedReports()));
console.log(`Wrote ${fileURLToPath(LIMITATIONS_FILE)}`);
