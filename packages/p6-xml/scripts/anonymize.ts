import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { anonymize, forbiddenWords, projectIdentity } from "../src/anonymize.ts";
import { parseXml } from "../src/read.ts";
import { mainCheckoutScratch } from "../src/safety.ts";

const [originalsArg, forbiddenArg] = process.argv.slice(2);
if (!originalsArg || !forbiddenArg) {
  console.error("Usage: pnpm --filter @batten/p6-xml anonymize <originals folder> <forbidden-words list>");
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

const xmlIn = (folder: string) =>
  readdirSync(folder).filter((name) => name.endsWith(".xml") && !name.startsWith(".")).map((name) => join(folder, name));

const subfolders = readdirSync(originals, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
  .map((entry) => join(originals, entry.name));

const selected = [originals, ...subfolders]
  .flatMap(xmlIn)
  .sort()
  .filter((path) => {
    const text = readFileSync(path, "utf8");
    return text.includes("<OutOfSequenceScheduleType>Progress Override") && text.includes("<EarlyStartDate>2");
  });

const fixtures = fileURLToPath(new URL("../fixtures/", import.meta.url));
mkdirSync(fixtures, { recursive: true });
const mapLines = ["fixture\toriginal\tproject ID\tproject-name words"];

selected.forEach((path, i) => {
  const number = i + 1;
  const name = `p${String(number).padStart(2, "0")}`;
  const xml = readFileSync(path, "utf8");
  const { projectName, projectId } = projectIdentity(parseXml(xml));
  const words = [...new Set(projectName.split(/[^A-Za-z0-9]+/).filter((word) => word.length >= 3))];
  const result = anonymize(xml, number, forbidden);
  writeFileSync(join(fixtures, `${name}.xml.gz`), gzipSync(Buffer.from(result.xml, "utf8"), { level: 9 }));
  writeFileSync(join(fixtures, `${name}.not-read.json`), `${JSON.stringify(result.notRead, null, 2)}\n`);
  mapLines.push([name, relative(originals, path), projectId, words.join(",")].join("\t"));
  console.log(`${name}  ${Buffer.byteLength(result.xml)} bytes`);
});

const scratch = mainCheckoutScratch();
mkdirSync(scratch, { recursive: true });
writeFileSync(join(scratch, "fixture-map.txt"), `${mapLines.join("\n")}\n`);
console.log(`${selected.length} fixtures written to ${fixtures}; fixture map at ${join(scratch, "fixture-map.txt")}`);
