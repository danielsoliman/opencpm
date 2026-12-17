import { readFileSync } from "node:fs";
import { createContext, runInContext, SourceTextModule } from "node:vm";

const EXERCISE = `(() => {
  if (typeof process !== "undefined") throw new Error("this context has process");
  const { calculate, exportP6Xml, importP6Xml, parseProject, readProjectFolder } = opencpm;
  const { schedule } = parseProject(JSON.parse(files));
  const { xml } = exportP6Xml(schedule);
  let folderError;
  try {
    readProjectFolder("examples/clinic");
  } catch (error) {
    folderError = error.message;
  }
  return JSON.stringify({ calculated: calculate(schedule), xml, schedule: importP6Xml(xml).read.schedule, folderError });
})()`;

const [staged] = process.argv.slice(2);
if (staged === undefined) throw new Error("usage: node --experimental-vm-modules no-node.ts <opencpm.mjs>, with the project's files as JSON on standard input");

const context = createContext({ files: readFileSync(0, "utf8") });
const module = new SourceTextModule(readFileSync(staged, "utf8"), { context, identifier: staged });
await module.link((specifier) => {
  throw new Error(`opencpm.mjs imports ${specifier}`);
});
await module.evaluate();
context.opencpm = module.namespace;
process.stdout.write(runInContext(EXERCISE, context));
