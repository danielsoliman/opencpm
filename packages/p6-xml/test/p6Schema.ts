import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { after } from "node:test";
import { fileURLToPath } from "node:url";
import type { Schedule } from "@opencpm/lang";
import { exportP6Xml as exportUnchecked, type ExportResult } from "../src/write.ts";

const SCRATCH = fileURLToPath(new URL("../../../.scratch/", import.meta.url));
const EXPORT_NAMESPACE = 'xmlns="http://xmlns.oracle.com/Primavera/P6/V18.8.1/API/BusinessObjects"';
const SCHEMA_NAMESPACE = 'xmlns="http://xmlns.oracle.com/Primavera/P6/V16.1/API/BusinessObjects"';
const XMLLINT_EXIT = { valid: 0, invalid: 3 };

export const DAY_OFF_WITHOUT_WORK_TIME_CPM_164 = "Element 'StandardWorkHours': Missing child element(s). Expected is ( WorkTime ).";

type P6Schema = { kind: "found"; path: string } | { kind: "absent"; reason: string };

function findP6Schema(): P6Schema {
  const fromEnv = process.env.OPENCPM_P6_SCHEMA;
  const path = fromEnv ? resolve(fromEnv) : join(SCRATCH, "p6apibo.xsd");
  if (existsSync(path)) return { kind: "found", path };
  if (fromEnv) throw new Error(`OPENCPM_P6_SCHEMA points at ${path}, which doesn't exist`);
  return { kind: "absent", reason: `no P6 schema at ${path}; set OPENCPM_P6_SCHEMA to its path` };
}

export const P6_SCHEMA = findP6Schema();

export function schemaProblems(schemaPath: string, exports: readonly string[]): string[] {
  if (exports.length === 0) return [];
  mkdirSync(SCRATCH, { recursive: true });
  const folder = mkdtempSync(join(SCRATCH, "p6-schema-"));
  try {
    const names = exports.map((xml, i) => {
      const name = `export-${i + 1}.xml`;
      writeFileSync(join(folder, name), xml.replace(EXPORT_NAMESPACE, SCHEMA_NAMESPACE));
      return name;
    });
    const { status, stderr, error } = spawnSync("xmllint", ["--noout", "--schema", schemaPath, ...names], { cwd: folder, encoding: "utf8", maxBuffer: 2 ** 28 });
    if (error) throw error;
    if (status === XMLLINT_EXIT.valid) return [];
    if (status !== XMLLINT_EXIT.invalid) throw new Error(`xmllint exited with ${status}: ${stderr}`);
    return stderr
      .split("\n")
      .filter((line) => line !== "" && !/^export-\d+\.xml (validates|fails to validate)$/.test(line))
      .map((line) => line.replaceAll(/\{http[^}]*\}/g, ""));
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

export const unexpected = (problems: readonly string[]) => problems.filter((problem) => !problem.endsWith(DAY_OFF_WITHOUT_WORK_TIME_CPM_164));

const exported = new Set<string>();

export function exportP6Xml(schedule: Schedule): ExportResult {
  const result = exportUnchecked(schedule);
  exported.add(result.xml);
  return result;
}

after(() => {
  if (P6_SCHEMA.kind === "absent") return;
  const problems = unexpected(schemaProblems(P6_SCHEMA.path, [...exported]));
  if (problems.length > 0) throw new Error(`P6's XML schema refuses this file's exports, numbered in the order they were made:\n${problems.slice(0, 20).join("\n")}`);
});
