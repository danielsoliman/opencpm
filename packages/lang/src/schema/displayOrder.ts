import type { CodeDefinition, CodeValueEntry, WbsNode } from "./schedule.ts";

type Sibling = { code: string; sortOrder?: number | undefined };

const RUNS = /\d+|\D+/g;
const isDigits = (run: string) => run.charCodeAt(0) >= 48 && run.charCodeAt(0) <= 57;
const textOrder = (a: string, b: string) => (a === b ? 0 : a < b ? -1 : 1);

function digitOrder(a: string, b: string): number {
  const left = a.replace(/^0+/, "");
  const right = b.replace(/^0+/, "");
  return left.length - right.length || textOrder(left, right);
}

export function codeOrder(a: string, b: string): number {
  const left = a.match(RUNS) ?? [];
  const right = b.match(RUNS) ?? [];
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const l = left[i]!;
    const r = right[i]!;
    const order = isDigits(l) && isDigits(r) ? digitOrder(l, r) : textOrder(l, r);
    if (order !== 0) return order;
  }
  return left.length - right.length || textOrder(a, b);
}

function siblingOrder(a: Sibling, b: Sibling): number {
  if (a.sortOrder !== undefined && b.sortOrder !== undefined && a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
  if (a.sortOrder === undefined && b.sortOrder !== undefined) return 1;
  if (a.sortOrder !== undefined && b.sortOrder === undefined) return -1;
  return codeOrder(a.code, b.code);
}

export function displayOrder<T extends { sortOrder?: number | undefined }>(siblings: readonly T[], codeOf: (sibling: T) => string): T[] {
  return [...siblings].sort((a, b) => siblingOrder({ code: codeOf(a), sortOrder: a.sortOrder }, { code: codeOf(b), sortOrder: b.sortOrder }));
}

export function wbsInDisplayOrder(wbs: readonly WbsNode[]): WbsNode[] {
  const key = (path: readonly string[]) => JSON.stringify(path);
  const sortOrderAt = new Map(wbs.map((node) => [key(node.path), node.sortOrder]));
  const ancestor = (node: WbsNode, depth: number): Sibling => ({
    code: node.path[depth]!,
    sortOrder: sortOrderAt.get(key(node.path.slice(0, depth + 1))),
  });
  return [...wbs].sort((a, b) => {
    for (let depth = 0; depth < Math.min(a.path.length, b.path.length); depth++) {
      if (a.path[depth] !== b.path[depth]) return siblingOrder(ancestor(a, depth), ancestor(b, depth));
    }
    return a.path.length - b.path.length;
  });
}

export function valuesInDisplayOrder(values: readonly CodeValueEntry[]): CodeValueEntry[] {
  return values.some((value) => value.sortOrder !== undefined) ? displayOrder(values, (value) => value.value) : [...values];
}

export function codesInDisplayOrder(codes: readonly CodeDefinition[]): CodeDefinition[] {
  return displayOrder(codes, (code) => code.name).map((code) => ({ ...code, values: valuesInDisplayOrder(code.values) }));
}
