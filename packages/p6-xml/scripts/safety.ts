import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { REWRITTEN_FIELDS, forbiddenWords } from "../src/anonymize.ts";
import { parseXml, type XmlElement } from "../src/read.ts";
import { checkFixture, forbiddenListPath, mainCheckoutScratch, ownerNames } from "../src/safety.ts";

const scratch = mainCheckoutScratch();
const forbiddenPath = forbiddenListPath();
const mapPath = join(scratch, "fixture-map.txt");
for (const path of [forbiddenPath, mapPath]) {
  if (!existsSync(path)) {
    console.error(`Missing ${path}. Run the anonymizer first.`);
    process.exit(1);
  }
}
const forbidden = forbiddenWords(readFileSync(forbiddenPath, "utf8"));
const map = readFileSync(mapPath, "utf8")
  .trim()
  .split("\n")
  .slice(1)
  .map((line) => {
    const [fixture = "", , projectId = "", words = ""] = line.split("\t");
    return { fixture, projectId, words: words.split(",").filter((word) => word !== "") };
  });
const identityWords = [...new Set(map.flatMap((entry) => [entry.projectId, ...entry.words]).filter((word) => word !== ""))];

const fixturesDir = fileURLToPath(new URL("../fixtures/", import.meta.url));
const fixtures = readdirSync(fixturesDir)
  .filter((name) => name.endsWith(".xml.gz"))
  .sort()
  .map((name) => {
    const xml = gunzipSync(readFileSync(join(fixturesDir, name))).toString("utf8");
    return { name: name.replace(".xml.gz", ""), xml, root: parseXml(xml) };
  });

type Field = { fixture: string; path: string; text: string; rewritten: boolean };
const allFields: Field[] = fixtures.flatMap(({ name, root }) => {
  const out: Field[] = [];
  const visit = (element: XmlElement, path: string) => {
    for (const child of element.children) {
      const p = path === "" ? child.name : `${path}/${child.name}`;
      if (child.text !== "") out.push({ fixture: name, path: p, text: child.text, rewritten: Object.hasOwn(REWRITTEN_FIELDS, p) });
      visit(child, p);
    }
  };
  visit(root, "");
  return out;
});
const fields = allFields.filter((field) => field.rewritten);
const textOf = (path: string) => fields.filter((field) => field.path === path).map((field) => field.text);
const distinct = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b));
const heading = (title: string) => console.log(`\n=== ${title} ===`);

heading("Safety check per fixture (forbidden words, owner's name, elements not read)");
const owner = ownerNames();
for (const { name, xml } of fixtures) {
  const problems = checkFixture(xml, forbidden, owner);
  console.log(`${name}: ${problems.length === 0 ? "pass" : `${problems.length} problem(s)`}`);
  for (const problem of problems.slice(0, 20)) {
    if (problem.kind === "forbidden-word") console.log(`  forbidden word "${problem.word}" at byte ${problem.at}`);
    else if (problem.kind === "owner-name") console.log(`  owner's name at byte ${problem.at}`);
    else console.log(`  element not read: ${problem.path}`);
  }
}

heading("Every hit for any original's project-name words or project ID, in the text fields");
const hitsOf = (text: string) => identityWords.filter((word) => text.toLowerCase().includes(word.toLowerCase()));
const identityHits = fields.flatMap((field) => {
  const words = hitsOf(field.text);
  return words.length === 0 ? [] : [`${field.fixture} ${field.path}: ${JSON.stringify(field.text)}  [${words.join(", ")}]`];
});
console.log(`Words checked: ${identityWords.join(", ")}`);
console.log(identityHits.length === 0 ? "(none)" : identityHits.join("\n"));
const otherHits = allFields.filter((field) => !field.rewritten && !/^\d{4}-\d{2}-\d{2}T/.test(field.text) && hitsOf(field.text).length > 0);
console.log(`Numbers and ObjectIds outside the text fields holding one of those words (dates skipped): ${otherHits.length}`);
for (const hit of otherHits.slice(0, 20)) console.log(`  ${hit.fixture} ${hit.path}: ${hit.text}  [${hitsOf(hit.text).join(", ")}]`);

heading("Calendar names");
console.log(distinct(textOf("Calendar/Name")).join("\n"));
heading("Exception names");
console.log("(P6 XML carries none)");
heading("Code types");
console.log(distinct(textOf("ActivityCodeType/Name")).join("\n"));
heading("Code values");
console.log(distinct(textOf("ActivityCode/CodeValue")).join("\n"));
heading("WBS codes");
console.log(distinct(textOf("Project/WBS/Code")).join(" | "));
heading("Runs of letters in Activity IDs");
console.log(distinct(textOf("Project/Activity/Id").flatMap((id) => id.match(/[A-Za-z]+/g) ?? [])).join(" "));

heading("Every distinct word across all names, most frequent first");
const nameWords = new Map<string, number>();
for (const path of ["Project/Activity/Name", "Project/WBS/Name", "Calendar/Name", "Project/Name"]) {
  for (const text of textOf(path)) {
    for (const word of text.match(/[\p{L}\p{N}]+/gu) ?? []) nameWords.set(word.toLowerCase(), (nameWords.get(word.toLowerCase()) ?? 0) + 1);
  }
}
const ranked = [...nameWords].sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
for (let i = 0; i < ranked.length; i += 10) {
  console.log(
    ranked
      .slice(i, i + 10)
      .map(([word, count]) => `${word} ${count}`)
      .join(", "),
  );
}

heading("50 random activity names per fixture");
function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
fixtures.forEach(({ name }, i) => {
  const names = fields.filter((field) => field.fixture === name && field.path === "Project/Activity/Name").map((field) => field.text);
  const random = seeded(i + 1);
  const picked = new Set<number>();
  while (picked.size < Math.min(50, names.length)) picked.add(Math.floor(random() * names.length));
  console.log(`\n${name}:`);
  for (const index of [...picked].sort((a, b) => a - b)) console.log(`  ${names[index]}`);
});
