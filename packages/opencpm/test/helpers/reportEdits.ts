type ReportEdit = (report: string) => string;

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
  "        constraint: z.ZodOptional<z.ZodNever>;",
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
  M1: (r) => once(r, "export type NotRead = Record<string, number>;", "export type NotRead = Record<string, string>;"),
  M2: (r) => once(r, "    what: string;\n    elements: readonly string[];\n", "    what: string;\n"),
  M3: (r) => once(r, 'readonly brand: "P6ObjectId";', 'readonly brand: "P6Id";'),
  M4: (r) => once(r, firstCodeList, firstCodeList.replace('        C0101: "C0101";', '        C0999: "C0999";\n        C0101: "C0101";')),
  M5: (r) => once(r, firstCodeList, firstCodeList.replace('\n        C0102: "C0102";', "")),
  M6: (r) => everywhere(r, "totalFloatHours: z.ZodNumber;", "totalFloatHours: z.ZodString;"),
  M7: (r) => once(r, '"resource-dependent" | "suspend-resume"', '"suspend-resume" | "resource-dependent"'),
  M8: (r) => withDeclaration(r, "export type A = ActivityResult;"),
  M9: (r) => withDeclaration(r, "export type Tree = {\n    name: string;\n    children: Tree[];\n};"),
  M10: (r) => once(r, "wbsSeparator: z.ZodPrefault<z.ZodString>;", "wbsSeparator: z.ZodString;"),
  M11: (r) => once(r, levelOfEffortProgress, '        kind: z.ZodLiteral<"level-of-effort">;\n        constraint: z.ZodOptional<z.ZodNever>;\n'),
  M12: (r) => everywhere(r, 'C0101: "C0101";', 'C0101: "C0101";\n        C0999: "C0999";'),
  M13: (r) => withDeclaration(r, "export type Broken = MissingType;"),
  M14: (r) => once(r, "openEndsCritical: z.ZodDefault<z.ZodBoolean>;", "openEndsCritical: z.ZodDefault<z.ZodString>;"),
  M15: (r) => once(once(r, '\n        C0303: "C0303";', ""), firstCodeList, firstCodeList.replace('        C0101: "C0101";', '        C0303: "C0303";\n        C0101: "C0101";')),
  M16: (r) => once(r, "export const calculate: (schedule: Schedule) => Calculated;", "export const calculate: (schedule: Schedule) => {};"),
  M17: (r) => once(r, "export const VERSION: string;", 'export const VERSION: "0.3.0";'),
  M18: (r) => once(r, 'const activityIdSchema: z.core.$ZodBranded<z.ZodString, "ActivityId", "out">;', 'const activityIdSchema: z.core.$ZodBranded<z.ZodString, "ActivityKey", "out">;'),
  M19: (r) => once(r, 'dataDate: z.core.$ZodBranded<z.ZodString, "LocalDateTime", "out">;\n        calendar:', 'dataDate: z.ZodDefault<z.core.$ZodBranded<z.ZodString, "LocalDateTime", "out">>;\n        calendar:'),
  M20: (r) => once(r, "export function parseProject(files: readonly SourceFile[]): {", "export function parseProject(files: SourceFile[]): {"),
} as const satisfies Record<string, ReportEdit>;
