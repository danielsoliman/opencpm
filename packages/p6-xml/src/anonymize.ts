import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { keepRead, notRead, type NotRead } from "./fields.ts";
import { parseXml, type XmlElement } from "./read.ts";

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
  "Project/Calendar/Name": "name",
  "Project/ActivityCodeType/Name": "name",
  "Project/ActivityCode/CodeValue": "name",
};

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

function rewrite(element: XmlElement, path: string, fixture: number, replace: (text: string, style: Style) => string): XmlElement {
  const style = REWRITTEN_FIELDS[path];
  const text = style === undefined ? element.text : style === "project-name" ? `Project ${pad(fixture)}` : replace(element.text, style);
  return {
    name: element.name,
    text,
    children: element.children.map((child) => rewrite(child, path === "" ? child.name : `${path}/${child.name}`, fixture, replace)),
  };
}

const escapeText = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function serialize(root: XmlElement): string {
  const lines: string[] = ['<?xml version="1.0" encoding="UTF-8"?>'];
  const write = (element: XmlElement, depth: number) => {
    const indent = "  ".repeat(depth);
    if (element.children.length > 0) {
      lines.push(`${indent}<${element.name}>`);
      for (const child of element.children) write(child, depth + 1);
      lines.push(`${indent}</${element.name}>`);
    } else if (element.text === "") {
      lines.push(`${indent}<${element.name}/>`);
    } else {
      lines.push(`${indent}<${element.name}>${escapeText(element.text)}</${element.name}>`);
    }
  };
  write(root, 0);
  return `${lines.join("\n")}\n`;
}

const textAt = (root: XmlElement, ...names: string[]) =>
  names.reduce<XmlElement | undefined>((element, name) => element?.children.find((child) => child.name === name), root)?.text.trim() ?? "";

export function projectIdentity(root: XmlElement): { projectName: string; projectId: string } {
  return { projectName: textAt(root, "Project", "Name"), projectId: textAt(root, "Project", "Id") };
}

export function anonymize(xml: string, fixture: number, forbidden: readonly string[]): { xml: string; notRead: NotRead } {
  const original = parseXml(xml);
  const replace = replacer(fixture, { ...projectIdentity(original), forbidden });
  return { xml: serialize(rewrite(keepRead(original), "", fixture, replace)), notRead: notRead(original) };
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
      return text.includes("<OutOfSequenceScheduleType>Progress Override") && text.includes("<EarlyStartDate>2");
    });
}
