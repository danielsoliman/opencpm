import { z } from "zod";
import { ERROR_CODES, LIMITATION_CODES, WARNING_CODES } from "./codes.ts";

const whereSchema = z.union([
  z.strictObject({ file: z.string(), line: z.number().int().positive() }),
  z.strictObject({ path: z.string() }),
]);

const base = {
  where: whereSchema,
  text: z.string().optional(),
  message: z.string(),
  suggestion: z.string().optional(),
};

/** The shape of a `Diagnostic`. */
export const diagnosticSchema = z.union([
  z.strictObject({ code: z.enum(ERROR_CODES), severity: z.never().optional(), ...base }),
  z.strictObject({ code: z.enum(WARNING_CODES), severity: z.literal("warning"), ...base }),
  z.strictObject({ code: z.enum(LIMITATION_CODES), severity: z.literal("limitation"), ...base }),
]);

/** A problem found in a schedule. `code` is stable (see `diagnosticCodes`). `severity` is absent for an error, which stops what reported it (loading, calculating or exporting), `warning` for a problem that doesn't, and `limitation` for something OpenCPM doesn't calculate yet. `where` is a file and line in `.cpm` text, a path in the data, or, from `importP6Xml`, a place in the P6 file. `suggestion`, when there is one, is a likely fix. */
export type Diagnostic = z.infer<typeof diagnosticSchema>;
export type ErrorDiagnostic = Extract<Diagnostic, { severity?: never }>;
export type Where = z.infer<typeof whereSchema>;

export const whereOf = (source: { file: string; line: number } | undefined, path: string): Where =>
  source ? { file: source.file, line: source.line } : { path };

const pathSegments = (path: string) => path.split(/[.[\]]+/).filter((segment) => segment !== "");

function compareDataPaths(a: string, b: string): number {
  const left = pathSegments(a);
  const right = pathSegments(b);
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const l = left[i]!;
    const r = right[i]!;
    if (l === r) continue;
    const bothIndexes = /^\d+$/.test(l) && /^\d+$/.test(r);
    return bothIndexes ? Number(l) - Number(r) : l < r ? -1 : 1;
  }
  return left.length - right.length;
}

function compareWhere(a: Where, b: Where): number {
  if ("file" in a && "file" in b) return a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1;
  if ("path" in a && "path" in b) return compareDataPaths(a.path, b.path);
  return "file" in a ? -1 : 1;
}

export function sortDiagnostics(diagnostics: readonly Diagnostic[]): Diagnostic[] {
  return [...diagnostics].sort((a, b) => (a.code === b.code ? compareWhere(a.where, b.where) : a.code < b.code ? -1 : 1));
}
