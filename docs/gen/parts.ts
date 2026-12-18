export type Part = { readonly kind: "own" | "copied"; readonly text: string };

export const own = (text: string): Part => ({ kind: "own", text });
export const copied = (text: string): Part => ({ kind: "copied", text });

export const joinParts = (parts: readonly Part[]) => parts.map((part) => part.text).join("");

export function frontMatter(title: Part, description: Part): Part[] {
  for (const { text } of [title, description]) if (/["\n]/.test(text)) throw new Error(`Front matter can't hold a quote or a line break: ${text}`);
  return [own('---\ntitle: "'), title, own('"\ndescription: "'), description, own('"\n---\n')];
}

export type FrontMatter = { readonly title: string; readonly description: string };

export function readFrontMatter(page: string): FrontMatter {
  const block = /^---\n([\s\S]*?)\n---\n/.exec(page)?.[1];
  const field = (name: string) => new RegExp(`^${name}: "(.*)"$`, "m").exec(block ?? "")?.[1];
  const title = field("title");
  const description = field("description");
  if (title === undefined || description === undefined) throw new Error(`Expected front matter with a title and a description, found: ${page.slice(0, 80)}`);
  return { title, description };
}

export function splitFirstHeading(markdown: string): { heading: string; rest: string } {
  const end = markdown.indexOf("\n");
  const firstLine = markdown.slice(0, end);
  if (!firstLine.startsWith("# ")) throw new Error(`Expected a first heading, found: ${firstLine}`);
  return { heading: firstLine.slice(2), rest: markdown.slice(end + 1) };
}

export function titledByFirstHeading(markdown: string, description: string): Part[] {
  const { heading, rest } = splitFirstHeading(markdown);
  return [...frontMatter(copied(heading), own(description)), copied(rest)];
}
