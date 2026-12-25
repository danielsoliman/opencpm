import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { forbiddenWords } from "../testkit/anonymize.ts";
import { regenerateFixtures } from "../testkit/regenerate.ts";
import { mainCheckoutScratch } from "../testkit/safety.ts";

const [originalsArg, forbiddenArg] = process.argv.slice(2);
if (!originalsArg || !forbiddenArg) {
  console.error("Usage: pnpm --filter @opencpm/p6-xml anonymize <originals folder> <forbidden-words list>");
  process.exit(1);
}
const callerDir = process.env.INIT_CWD ?? process.cwd();
const originals = resolve(callerDir, originalsArg);
const forbiddenPath = resolve(callerDir, forbiddenArg);
if (!existsSync(forbiddenPath)) {
  console.error(`No forbidden-words list at ${forbiddenPath}. The anonymizer doesn't run without it.`);
  process.exit(1);
}
const forbidden = forbiddenWords(readFileSync(forbiddenPath, "utf8"));
if (forbidden.length === 0) {
  console.error(`The forbidden-words list at ${forbiddenPath} is empty.`);
  process.exit(1);
}

const fixtures = fileURLToPath(new URL("../fixtures/", import.meta.url));
mkdirSync(fixtures, { recursive: true });
const regenerated = regenerateFixtures({ originals, fixtures, forbidden });
for (const { fixture, bytes, isNew } of regenerated) console.log(`${fixture}  ${bytes} bytes${isNew ? "  new" : ""}`);

const mapLines = [
  "fixture\toriginal\tproject ID\tproject-name words",
  ...regenerated.map(({ fixture, original, projectId, projectNameWords }) => [fixture, original, projectId, projectNameWords.join(",")].join("\t")),
];
const scratch = mainCheckoutScratch();
mkdirSync(scratch, { recursive: true });
writeFileSync(join(scratch, "fixture-map.txt"), `${mapLines.join("\n")}\n`);
console.log(`${regenerated.length} fixtures written to ${fixtures}; fixture map at ${join(scratch, "fixture-map.txt")}`);
