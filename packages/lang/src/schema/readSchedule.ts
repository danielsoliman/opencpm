import type { z } from "zod";
import type { Diagnostic } from "./diagnostic.ts";
import { sortDiagnostics } from "./diagnostic.ts";
import { projectChecks } from "./projectChecks.ts";
import { dataPath, issuesOf, requireShape } from "./requireInput.ts";
import { scheduleSchema, type Schedule } from "./schedule.ts";

function issueDiagnostics(issue: z.core.$ZodIssue): Diagnostic[] {
  if (issue.code === "unrecognized_keys") {
    return issue.keys.map((key) => ({
      code: "C0801",
      where: { path: dataPath([...issue.path, key]) },
      message: `Unknown field "${key}"`,
    }));
  }
  return [{ code: "C0801", where: { path: dataPath(issue.path) }, message: issue.message }];
}

export function readShape(data: unknown): { schedule?: Schedule; diagnostics: Diagnostic[] } {
  const result = scheduleSchema.safeParse(data);
  if (result.success) return { schedule: result.data, diagnostics: [] };
  return { diagnostics: sortDiagnostics(issuesOf(result.error.issues).flatMap(issueDiagnostics)) };
}

/** Checks data built in code or loaded from JSON and fills in defaults, with the same checks `parseProject` runs on text. Returns a `schedule` when the data passes, otherwise no `schedule` and one diagnostic per problem, located by its path in the data or, for an item that carries a `source`, by file and line. Data that doesn't fit the `Schedule` shape gives only `C0801` diagnostics; loops, predecessors that don't exist and the rest are checked once the shape fits. */
export function readSchedule(data: unknown): { schedule?: Schedule; diagnostics: Diagnostic[] } {
  const read = readShape(data);
  const problems = read.schedule ? projectChecks(read.schedule) : [];
  return problems.length > 0 ? { diagnostics: problems } : read;
}

export const requireSchedule = (data: unknown, caller: string): Schedule => requireShape(scheduleSchema, data, `${caller} needs a Schedule`);
