import type { z } from "zod";
import type { Diagnostic } from "./diagnostic.ts";
import { sortDiagnostics } from "./diagnostic.ts";
import { scheduleSchema, type Schedule } from "./schedule.ts";

export function dataPath(path: readonly PropertyKey[]): string {
  return path
    .map((segment, i) => (typeof segment === "number" ? `[${segment}]` : i === 0 ? String(segment) : `.${String(segment)}`))
    .join("");
}

function issueDiagnostics(issue: z.core.$ZodIssue): Diagnostic[] {
  if (issue.code === "unrecognized_keys") {
    return issue.keys.map((key) => ({
      code: "B0801",
      where: { path: dataPath([...issue.path, key]) },
      message: `Unknown field "${key}"`,
    }));
  }
  return [{ code: "B0801", where: { path: dataPath(issue.path) }, message: issue.message }];
}

export function readSchedule(data: unknown): { schedule?: Schedule; diagnostics: Diagnostic[] } {
  const result = scheduleSchema.safeParse(data);
  if (result.success) return { schedule: result.data, diagnostics: [] };
  return { diagnostics: sortDiagnostics(result.error.issues.flatMap(issueDiagnostics)) };
}
