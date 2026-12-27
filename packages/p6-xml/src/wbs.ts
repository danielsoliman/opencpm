import type { Diagnostic } from "@opencpm/lang";
import { inTheFile, P6FileError } from "./p6FileError.ts";
import type { P6ObjectId } from "./read.ts";

export type P6Wbs = { objectId: P6ObjectId; parent?: P6ObjectId; code?: string; name: string; sequenceNumber?: number; where: string };

type Coded = P6Wbs & { segment: string };

function withMadeUpCodes(nodes: readonly P6Wbs[], parentOf: (node: P6Wbs) => P6Wbs | undefined): Coded[] {
  const siblings = new Map<P6Wbs | undefined, P6Wbs[]>();
  for (const node of nodes) {
    const parent = parentOf(node);
    siblings.set(parent, [...(siblings.get(parent) ?? []), node]);
  }
  const segments = new Map<P6Wbs, string>();
  for (const group of siblings.values()) {
    const taken = new Set(group.flatMap((node) => (node.code === undefined ? [] : [node.code])));
    let n = 1;
    for (const node of group) {
      if (node.code !== undefined) continue;
      while (taken.has(`_${n}`)) n++;
      taken.add(`_${n}`);
      segments.set(node, `_${n}`);
    }
  }
  return nodes.map((node) => ({ ...node, segment: node.code ?? segments.get(node) ?? "" }));
}

export function wbsPaths(nodes: readonly P6Wbs[], separator: string): { paths: Map<P6ObjectId, string[]>; diagnostics: Diagnostic[] } {
  const byId = new Map(nodes.map((node) => [node.objectId, node]));
  const parentOf = (node: P6Wbs) => (node.parent === undefined ? undefined : byId.get(node.parent));
  const coded = new Map(withMadeUpCodes(nodes, parentOf).map((node) => [node.objectId, node]));

  const diagnostics: Diagnostic[] = nodes.flatMap((node) =>
    node.code !== undefined && (node.code.includes(".") || node.code.includes(separator))
      ? [
          {
            code: "C0509",
            where: { path: node.where },
            message: `WBS code "${node.code}" contains "." or the WBS separator "${separator}"`,
          } satisfies Diagnostic,
        ]
      : [],
  );

  const paths = new Map<P6ObjectId, string[]>();
  const visiting = new Set<P6ObjectId>();
  const pathOf = (node: Coded): string[] => {
    const known = paths.get(node.objectId);
    if (known) return known;
    if (visiting.has(node.objectId)) throw new P6FileError(inTheFile(`WBS ObjectId ${node.objectId} is its own ancestor`));
    visiting.add(node.objectId);
    const parent = node.parent === undefined ? undefined : coded.get(node.parent);
    const path = parent ? [...pathOf(parent), node.segment] : [node.segment];
    paths.set(node.objectId, path);
    return path;
  };
  coded.forEach(pathOf);

  return { paths, diagnostics };
}
