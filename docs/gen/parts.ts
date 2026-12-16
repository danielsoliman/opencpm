export type Part = { readonly kind: "own" | "copied"; readonly text: string };

export const own = (text: string): Part => ({ kind: "own", text });
export const copied = (text: string): Part => ({ kind: "copied", text });

export const joinParts = (parts: readonly Part[]) => parts.map((part) => part.text).join("");

export const frontMatter = (title: Part): Part[] => [own('---\ntitle: "'), title, own('"\n---\n')];

export function splitFirstHeading(markdown: string): { heading: string; rest: string } {
  const end = markdown.indexOf("\n");
  const firstLine = markdown.slice(0, end);
  if (!firstLine.startsWith("# ")) throw new Error(`Expected a first heading, found: ${firstLine}`);
  return { heading: firstLine.slice(2), rest: markdown.slice(end + 1) };
}

export function titledByFirstHeading(markdown: string): Part[] {
  const { heading, rest } = splitFirstHeading(markdown);
  return [...frontMatter(copied(heading)), copied(rest)];
}
