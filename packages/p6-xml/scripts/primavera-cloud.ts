import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { projectIdSchema } from "@opencpm/lang";
import { exportP6Xml } from "../src/write.ts";
import { ANSWERED_BY_PRIMAVERA_CLOUD } from "../test/fixtures.ts";
import { answersFile, answersFromPrimaveraCloud } from "../testkit/answers.ts";

const [command, folderArg, ...names] = process.argv.slice(2);
if ((command !== "export" && command !== "save") || !folderArg) {
  console.error("Usage: pnpm --filter @opencpm/p6-xml primavera-cloud <export|save> <folder> [<schedule>...]");
  process.exit(1);
}
const unknown = names.filter((name) => !ANSWERED_BY_PRIMAVERA_CLOUD.some((answered) => answered.name === name));
if (unknown.length > 0) {
  console.error(`No such schedule: ${unknown.join(", ")}. Pick from ${ANSWERED_BY_PRIMAVERA_CLOUD.map(({ name }) => name).join(", ")}`);
  process.exit(1);
}
const asked = names.length === 0 ? ANSWERED_BY_PRIMAVERA_CLOUD : ANSWERED_BY_PRIMAVERA_CLOUD.filter(({ name }) => names.includes(name));
const folder = resolve(process.env.INIT_CWD ?? process.cwd(), folderArg);
mkdirSync(folder, { recursive: true });
const run = new Date().toISOString().replace(/\D/g, "").slice(0, 14);

for (const { name, schedule, answersPath } of asked) {
  if (command === "export") {
    const authored = schedule();
    const id = projectIdSchema.parse(`KEY-${run}-${name}`);
    const { xml, diagnostics } = exportP6Xml({ ...authored, project: { ...authored.project, id } });
    writeFileSync(join(folder, `${name}.xml`), xml);
    console.log([`${name}.xml: project ${id}`, ...diagnostics.map(({ code, message }) => `  ${code} ${message}`)].join("\n"));
  } else {
    const answers = answersFromPrimaveraCloud(JSON.parse(readFileSync(join(folder, `${name}.json`), "utf8")));
    writeFileSync(answersPath, answersFile(answers));
    console.log(`${name}: ${answers.length} activities saved to ${answersPath}`);
  }
}
