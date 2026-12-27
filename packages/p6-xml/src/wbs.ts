import { MAX_LENGTH, type Diagnostic } from "@opencpm/lang";
import { isBlank, quoted, wbsItem, type Item } from "./items.ts";
import { diagnosticOf, P6FileError, problemAt } from "./p6FileError.ts";
import { fieldOf, type Placed } from "./place.ts";
import type { P6ObjectId, ShortenedId } from "./read.ts";
import { shortenedIds } from "./shortenedIds.ts";
import { separatorInWbsCode, wbsCodeProblem } from "./values.ts";

export type P6Wbs = { placed: Placed<"Project/WBS">; objectId: P6ObjectId; parent?: P6ObjectId; code?: string; name: string };

type ParentOf = (node: P6Wbs) => P6Wbs | undefined;

function codesInTheSchedule(nodes: readonly P6Wbs[], parentOf: ParentOf, separator: string): (node: P6Wbs) => string {
  const siblings = new Map<P6Wbs | undefined, P6Wbs[]>();
  for (const node of nodes) {
    const parent = parentOf(node);
    const group = siblings.get(parent);
    if (group) group.push(node);
    else siblings.set(parent, [node]);
  }
  const inSchedule = new Map<P6Wbs, string>();
  for (const group of siblings.values()) {
    const inP6 = group.flatMap((node) => (node.code === undefined ? [] : [node.code]));
    const shortened = shortenedIds(inP6, MAX_LENGTH.wbsCode, separator === "-" ? "_" : "-");
    const taken = new Set(inP6);
    let n = 1;
    for (const node of group) {
      if (node.code !== undefined) {
        inSchedule.set(node, shortened.get(node.code) ?? node.code);
        continue;
      }
      while (taken.has(`_${n}`)) n++;
      taken.add(`_${n}`);
      inSchedule.set(node, `_${n}`);
    }
  }
  return (node) => inSchedule.get(node) ?? "";
}

function codesFromTheTop(node: P6Wbs, parentOf: ParentOf, separator: string): string | undefined {
  const codes: string[] = [];
  for (let at: P6Wbs | undefined = node; at; at = parentOf(at)) {
    if (at.code === undefined) return undefined;
    codes.push(at.code);
  }
  return codes.reverse().join(separator);
}

const bothNames = (first: string, later: string) => {
  if (isBlank(first) || isBlank(later)) return "";
  return first === later ? `, both named ${quoted(first)}` : `, ${quoted(first)} and ${quoted(later)}`;
};

export type WbsRead = {
  paths: ReadonlyMap<P6ObjectId, string[]>;
  itemOf: (node: P6Wbs) => Item;
  shortenedCodes: ShortenedId[];
  separatorsInCodes: Diagnostic[];
  outsideTheRules: Diagnostic[];
  clashes: Diagnostic[];
};

export function readWbs(nodes: readonly P6Wbs[], separator: string): WbsRead {
  const byId = new Map(nodes.map((node) => [node.objectId, node]));
  const parentOf: ParentOf = (node) => (node.parent === undefined ? undefined : byId.get(node.parent));
  const codeOf = codesInTheSchedule(nodes, parentOf, separator);

  const paths = new Map<P6ObjectId, string[]>();
  const visiting = new Set<P6ObjectId>();
  const pathOf = (node: P6Wbs): string[] => {
    const known = paths.get(node.objectId);
    if (known) return known;
    if (visiting.has(node.objectId)) {
      const item = wbsItem({ codes: undefined, name: node.name, code: node.code, objectId: node.objectId });
      throw new P6FileError(problemAt(item, fieldOf(node.placed, "ParentObjectId"), "it sits under itself. Export the project from P6 again."));
    }
    visiting.add(node.objectId);
    const parent = parentOf(node);
    const path = parent ? [...pathOf(parent), codeOf(node)] : [codeOf(node)];
    paths.set(node.objectId, path);
    return path;
  };
  byId.forEach(pathOf);

  const shortenedCodes = nodes.flatMap(({ objectId, code }): ShortenedId[] => {
    const path = paths.get(objectId) ?? [];
    return code === undefined || code === path.at(-1) ? [] : [{ of: "wbs", id: path.join("."), fullId: code }];
  });

  const separatorIn = ({ code }: P6Wbs) => (code === undefined ? undefined : separatorInWbsCode(code, separator));
  const outside = ({ code }: P6Wbs) => (code === undefined ? undefined : wbsCodeProblem(code));
  const itemOf = (node: P6Wbs) => {
    const { name, code, objectId } = node;
    if (separatorIn(node) !== undefined || outside(node) !== undefined) return wbsItem({ codes: undefined, name, code: undefined, objectId });
    return wbsItem({ codes: codesFromTheTop(node, parentOf, separator), name, code, objectId });
  };
  const atTheCode = (code: "C0502" | "C0509" | "C0801", node: P6Wbs, item: Item, wrong: string) => diagnosticOf(code, problemAt(item, fieldOf(node.placed, "Code"), wrong));

  const separatorsInCodes = nodes.flatMap((node) => {
    const wrong = separatorIn(node);
    return wrong === undefined ? [] : [atTheCode("C0509", node, itemOf(node), wrong)];
  });
  const outsideTheRules = [...byId.values()].flatMap((node) => {
    const wrong = outside(node);
    return wrong === undefined ? [] : [atTheCode("C0801", node, itemOf(node), wrong)];
  });

  const firstByCode = new Map<P6Wbs | undefined, Map<string, P6Wbs>>();
  const clashes = nodes.flatMap((node) => {
    const kept = byId.get(node.objectId) ?? node;
    const parent = parentOf(kept);
    const beside = firstByCode.get(parent) ?? new Map<string, P6Wbs>();
    firstByCode.set(parent, beside);
    const first = beside.get(codeOf(kept));
    if (first) {
      const item = wbsItem({ codes: codesFromTheTop(kept, parentOf, separator), name: undefined, code: kept.code, objectId: kept.objectId });
      return [atTheCode("C0502", node, item, `two WBS side by side have this code${bothNames(first.name, node.name)}`)];
    }
    beside.set(codeOf(kept), node);
    return [];
  });

  return { paths, itemOf, shortenedCodes, separatorsInCodes, outsideTheRules, clashes };
}
