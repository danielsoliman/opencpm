import type { z } from "zod";

type Issue = z.core.$ZodIssue;

const fewestProblems = (options: readonly Issue[][]): Issue[] => options.reduce((best, option) => (option.length < best.length ? option : best));

export function issuesOf(issues: readonly Issue[]): Issue[] {
  return issues.flatMap((issue) => {
    if (issue.code !== "invalid_union" || issue.errors.length === 0) return [issue];
    return fewestProblems(issue.errors.map(issuesOf)).map((inside) => ({ ...inside, path: [...issue.path, ...inside.path] }));
  });
}

export function dataPath(path: readonly PropertyKey[]): string {
  return path
    .map((segment, i) => (typeof segment === "number" ? `[${segment}]` : i === 0 ? String(segment) : `.${String(segment)}`))
    .join("");
}

export function describeValue(value: unknown): string {
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) return "a list";
  if (typeof value === "object" && value !== null) return "an object";
  return String(value);
}

export function requireShape<Schema extends z.ZodType>(schema: Schema, data: unknown, needs: string): z.output<Schema> {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  const problems = issuesOf(result.error.issues).map((issue) => (issue.path.length === 0 ? issue.message : `${dataPath(issue.path)}: ${issue.message}`));
  throw new TypeError(`${needs}: ${problems.join("; ")}`);
}
