import { readFileSync, readdirSync } from "node:fs";
import { MAX_LENGTH } from "@opencpm/lang";
import { join } from "node:path";
import { keepRead, notRead, type NotRead } from "../src/fields.ts";
import { serialize } from "../src/print.ts";
import { parseXml, type XmlElement } from "../src/read.ts";

type Style = "name" | "identifier";

export const REWRITTEN_FIELDS: Record<string, Style | "project-name"> = {
  "Project/Id": "identifier",
  "Project/Name": "project-name",
  "Project/Activity/Name": "name",
  "Project/Activity/Id": "identifier",
  "Project/WBS/Name": "name",
  "Project/WBS/Code": "identifier",
  "Calendar/Name": "name",
  "ActivityCodeType/Name": "name",
  "ActivityCode/CodeValue": "name",
  "ActivityCode/Description": "name",
  "Project/Calendar/Name": "name",
  "Project/ActivityCodeType/Name": "name",
  "Project/ActivityCode/CodeValue": "name",
  "Project/ActivityCode/Description": "name",
};

const CUT_TO: Readonly<Record<string, number>> = {
  "Project/Activity/Name": MAX_LENGTH.activityName,
  "ActivityCodeType/Name": MAX_LENGTH.codeType,
  "Project/ActivityCodeType/Name": MAX_LENGTH.codeType,
  "ActivityCode/Description": MAX_LENGTH.codeDescription,
  "Project/ActivityCode/Description": MAX_LENGTH.codeDescription,
};

const CODE_VALUE_PATHS = new Set(["ActivityCode/CodeValue", "Project/ActivityCode/CodeValue"]);

export type Replacements = {
  projectName: string;
  projectId: string;
  forbidden: readonly string[];
};

const pad = (n: number) => String(n).padStart(2, "0");

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function forbiddenWords(list: string): string[] {
  return list
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
}

function replacer(fixture: number, { projectName, projectId, forbidden }: Replacements) {
  const project = pad(fixture);
  const table = new Map<string, Record<Style, string>>();
  forbidden.forEach((word, i) => {
    const key = word.toLowerCase();
    if (!table.has(key)) table.set(key, { name: `Name${pad(i + 1)}`, identifier: `Name${pad(i + 1)}` });
  });
  table.set(projectId.toLowerCase(), { name: `P${project}`, identifier: `P${project}` });
  table.set(projectName.toLowerCase(), { name: `Project ${project}`, identifier: `P${project}` });
  const keys = [...table.keys()].filter((key) => key !== "").sort((a, b) => b.length - a.length);
  const pattern = new RegExp(keys.map(escapeRegExp).join("|"), "gi");
  return (text: string, style: Style) => text.replace(pattern, (match) => table.get(match.toLowerCase())?.[style] ?? match);
}

const childText = (element: XmlElement, name: string) => element.children.find((child) => child.name === name)?.text.trim();

function codeValueLimits(root: XmlElement): (codeValue: XmlElement) => number {
  const project = root.children.filter((child) => child.name === "Project");
  const codeTypes = [root, ...project].flatMap((holder) => holder.children.filter((child) => child.name === "ActivityCodeType"));
  const lengths = new Map(codeTypes.map((type) => [childText(type, "ObjectId"), Number(childText(type, "Length") ?? MAX_LENGTH.codeValue)]));
  return (codeValue) => Math.min(MAX_LENGTH.codeValue, lengths.get(childText(codeValue, "CodeTypeObjectId")) ?? MAX_LENGTH.codeValue);
}

type Rewrite = { fixture: number; replace: (text: string, style: Style) => string; codeValueLimit: (codeValue: XmlElement) => number };

function rewrite(element: XmlElement, path: string, parent: XmlElement | undefined, how: Rewrite): XmlElement {
  const style = REWRITTEN_FIELDS[path];
  const replaced = style === undefined ? element.text : style === "project-name" ? `Project ${pad(how.fixture)}` : how.replace(element.text, style);
  const limit = CODE_VALUE_PATHS.has(path) && parent ? how.codeValueLimit(parent) : CUT_TO[path];
  const text = limit === undefined ? replaced : replaced.slice(0, limit).trimEnd();
  return {
    name: element.name,
    text,
    children: element.children.map((child) => rewrite(child, path === "" ? child.name : `${path}/${child.name}`, element, how)),
  };
}

const textAt = (root: XmlElement, ...names: string[]) =>
  names.reduce<XmlElement | undefined>((element, name) => element?.children.find((child) => child.name === name), root)?.text.trim() ?? "";

export function projectIdentity(root: XmlElement): { projectName: string; projectId: string } {
  return { projectName: textAt(root, "Project", "Name"), projectId: textAt(root, "Project", "Id") };
}

export function anonymize(xml: string, fixture: number, forbidden: readonly string[]): { xml: string; notRead: NotRead } {
  const original = parseXml(xml);
  const replace = replacer(fixture, { ...projectIdentity(original), forbidden });
  const kept = keepRead(original);
  return { xml: serialize(rewrite(kept, "", undefined, { fixture, replace, codeValueLimit: codeValueLimits(kept) })), notRead: notRead(original) };
}

const xmlIn = (folder: string) =>
  readdirSync(folder)
    .filter((name) => name.endsWith(".xml") && !name.startsWith("."))
    .map((name) => join(folder, name));

export function selectOriginals(folder: string): string[] {
  const subfolders = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => join(folder, entry.name));
  return [folder, ...subfolders]
    .flatMap(xmlIn)
    .sort()
    .filter((path) => {
      const text = readFileSync(path, "utf8");
      const calculated = ["Progress Override", "Retained Logic"].some((option) => text.includes(`<OutOfSequenceScheduleType>${option}`));
      return calculated && ["<EarlyStartDate>2", "<RemainingLateStartDate>2", "<RemainingLateFinishDate>2"].some((date) => text.includes(date));
    });
}
