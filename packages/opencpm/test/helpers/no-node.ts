import { readFileSync } from "node:fs";
import { createContext, runInContext, SourceTextModule } from "node:vm";

const EXERCISE = `(() => {
  if (typeof process !== "undefined") throw new Error("this context has process");
  const { calculate, compareWithP6, exportP6Xml, importP6Xml, parseProject, readProjectFolder } = opencpm;
  const { files, p6Xml } = JSON.parse(input);
  const { schedule } = parseProject(files);
  const { xml } = exportP6Xml(schedule);
  let folderError;
  try {
    readProjectFolder("examples/clinic");
  } catch (error) {
    folderError = error.message;
  }
  return JSON.stringify({ calculated: calculate(schedule), xml, schedule: importP6Xml(xml).read.schedule, comparison: compareWithP6(importP6Xml(p6Xml).read), folderError });
})()`;

const [staged] = process.argv.slice(2);
if (staged === undefined) throw new Error("usage: node --experimental-vm-modules no-node.ts <opencpm.mjs>, with the project's files and a P6 export's text as JSON on standard input");

const context = createContext({ input: readFileSync(0, "utf8") });
const module = new SourceTextModule(readFileSync(staged, "utf8"), { context, identifier: staged });
await module.link((specifier) => {
  throw new Error(`opencpm.mjs imports ${specifier}`);
});
await module.evaluate();
context.opencpm = module.namespace;
process.stdout.write(runInContext(EXERCISE, context));
