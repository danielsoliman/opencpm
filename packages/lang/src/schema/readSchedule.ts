import type { z } from "zod";
import type { Diagnostic } from "./diagnostic.ts";
import { sortDiagnostics } from "./diagnostic.ts";
import { dataPath, requireShape } from "./requireInput.ts";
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

/** Checks data built in code or loaded from JSON against the `Schedule` shape and fills in defaults. Returns a `schedule` when the data fits, otherwise no `schedule` and one `C0801` diagnostic per problem, located by its path in the data. Checks shape only: run `calculate` for logic problems such as loops. */
export function readSchedule(data: unknown): { schedule?: Schedule; diagnostics: Diagnostic[] } {
  const result = scheduleSchema.safeParse(data);
  if (result.success) return { schedule: result.data, diagnostics: [] };
  return { diagnostics: sortDiagnostics(result.error.issues.flatMap(issueDiagnostics)) };
}

export const requireSchedule = (data: unknown, caller: string): Schedule => requireShape(scheduleSchema, data, `${caller} needs a Schedule`);
