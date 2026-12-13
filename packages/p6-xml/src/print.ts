export type PrintedElement = {
  name: string;
  text: string;
  attributes?: Readonly<Record<string, string>>;
  children: readonly PrintedElement[];
};

const escapeText = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttribute = (text: string) => escapeText(text).replace(/"/g, "&quot;");

const openTag = ({ name, attributes = {} }: PrintedElement) =>
  [name, ...Object.entries(attributes).map(([key, value]) => `${key}="${escapeAttribute(value)}"`)].join(" ");

export function serialize(root: PrintedElement): string {
  const lines: string[] = ['<?xml version="1.0" encoding="UTF-8"?>'];
  const write = (element: PrintedElement, depth: number) => {
    const indent = "  ".repeat(depth);
    if (element.children.length > 0) {
      lines.push(`${indent}<${openTag(element)}>`);
      for (const child of element.children) write(child, depth + 1);
      lines.push(`${indent}</${element.name}>`);
    } else if (element.text === "") {
      lines.push(`${indent}<${openTag(element)}/>`);
    } else {
      lines.push(`${indent}<${openTag(element)}>${escapeText(element.text)}</${element.name}>`);
    }
  };
  write(root, 0);
  return `${lines.join("\n")}\n`;
}
