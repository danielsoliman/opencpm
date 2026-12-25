import { readFileSync } from "node:fs";

const [library, file] = process.argv.slice(2);
if (library === undefined || file === undefined) throw new Error("usage: node import-app.ts <opencpm> <a P6 XML file>");

const { importP6Xml }: typeof import("../../src/index.ts") = await import(library);
try {
  const { diagnostics } = importP6Xml(readFileSync(file, "utf8"));
  console.log(`returned ${JSON.stringify(diagnostics)}`);
} catch (error) {
  console.log(`threw ${error}`);
}
