type ReportEdit = { readonly what: string; readonly apply: (report: string) => string };

function once(report: string, from: string, to: string): string {
  const first = report.indexOf(from);
  if (first < 0 || report.indexOf(from, first + 1) >= 0) throw new Error(`Expected exactly one occurrence in the report: ${from}`);
  return report.slice(0, first) + to + report.slice(first + from.length);
}

function everywhere(report: string, from: string, to: string): string {
  if (report.split(from).length < 3) throw new Error(`Expected at least two occurrences in the report: ${from}`);
  return report.replaceAll(from, to);
}

const withDeclaration = (report: string, declaration: string) => once(report, "\n```\n", `\n// @public\n${declaration}\n\n\`\`\`\n`);

const firstCodeList = '    code: z.ZodEnum<{\n        C0101: "C0101";\n        C0102: "C0102";';

const levelOfEffortProgress = [
  '        kind: z.ZodLiteral<"level-of-effort">;',
  "        progress: z.ZodDefault<z.ZodDiscriminatedUnion<[z.ZodObject<{",
  '            status: z.ZodLiteral<"not-started">;',
  "        }, z.core.$strict>, z.ZodObject<{",
  '            status: z.ZodLiteral<"in-progress">;',
  '            actualStart: z.core.$ZodBranded<z.ZodString, "LocalDateTime", "out">;',
  "        }, z.core.$strict>, z.ZodObject<{",
  '            status: z.ZodLiteral<"complete">;',
  '            actualStart: z.core.$ZodBranded<z.ZodString, "LocalDateTime", "out">;',
  '            actualFinish: z.core.$ZodBranded<z.ZodString, "LocalDateTime", "out">;',
  '        }, z.core.$strict>], "status">>;',
  "",
].join("\n");

export const reportEdits = {
  M1: { what: "NotRead holds text instead of numbers", apply: (r) => once(r, "export type NotRead = Record<string, number>;", "export type NotRead = Record<string, string>;") },
  M2: { what: "NotReadGroup loses elements", apply: (r) => once(r, "    what: string;\n    elements: readonly string[];\n", "    what: string;\n") },
  M3: { what: "P6ObjectId's brand is renamed", apply: (r) => once(r, 'readonly brand: "P6ObjectId";', 'readonly brand: "P6Id";') },
  M4: { what: "C0999 joins the error codes", apply: (r) => once(r, firstCodeList, firstCodeList.replace('        C0101: "C0101";', '        C0999: "C0999";\n        C0101: "C0101";')) },
  M5: { what: "C0102 leaves the error codes", apply: (r) => once(r, firstCodeList, firstCodeList.replace('\n        C0102: "C0102";', "")) },
  M6: { what: "totalFloatHours becomes a string", apply: (r) => once(r, "totalFloatHours: z.ZodNumber;", "totalFloatHours: z.ZodString;") },
  M7: { what: "RecordedLimitation's union is reordered", apply: (r) => once(r, '"resource-dependent" | "expected-finish" | "suspend-resume"', '"suspend-resume" | "resource-dependent" | "expected-finish"') },
  M8: { what: "A shorter alias for ActivityResult", apply: (r) => withDeclaration(r, "export type A = ActivityResult;") },
  M9: { what: "A self-referencing Tree type", apply: (r) => withDeclaration(r, "export type Tree = {\n    name: string;\n    children: Tree[];\n};") },
  M10: { what: "wbsSeparator loses its default", apply: (r) => once(r, "wbsSeparator: z.ZodPrefault<z.ZodString>;", "wbsSeparator: z.ZodString;") },
  M11: { what: "progress leaves level-of-effort only", apply: (r) => once(r, levelOfEffortProgress, '        kind: z.ZodLiteral<"level-of-effort">;\n') },
  M12: { what: "C0999 joins every code list", apply: (r) => everywhere(r, 'C0101: "C0101";', 'C0101: "C0101";\n        C0999: "C0999";') },
  M13: { what: "A type that names a missing type", apply: (r) => withDeclaration(r, "export type Broken = MissingType;") },
  M14: { what: "openEndsCritical becomes a string", apply: (r) => once(r, "openEndsCritical: z.ZodDefault<z.ZodBoolean>;", "openEndsCritical: z.ZodDefault<z.ZodString>;") },
} as const satisfies Record<string, ReportEdit>;
