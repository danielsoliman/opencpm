import type { P6ObjectId } from "./read.ts";

export type Item = string & { readonly brand: "Item" };

const LONGEST_SHOWN = 60;

const HALF_AN_EMOJI_AT_END = /[\uD800-\uDBFF]$/;

export const firstCharacters = (text: string, count: number) => text.slice(0, count).replace(HALF_AN_EMOJI_AT_END, "");

const shown = (text: string) => (text.length <= LONGEST_SHOWN ? text : `${firstCharacters(text, LONGEST_SHOWN)}…`);

export const quoted = (text: string) => JSON.stringify(shown(text));

const NEEDS_NO_QUOTES = /^[A-Za-z0-9._-]+$/;

export const idText = (id: string) => (NEEDS_NO_QUOTES.test(id) ? shown(id) : quoted(id));

export const isBlank = (name: string | undefined): name is undefined => name === undefined || name.trim() === "";

const quotedName = (name: string | undefined) => (isBlank(name) ? undefined : quoted(name));

const withObjectId = (objectId: P6ObjectId | undefined) => (objectId === undefined ? undefined : `with ObjectId ${idText(objectId)}`);

const startOfMessage = (name: string) => `${name.charAt(0).toUpperCase()}${name.slice(1)}` as Item;

function named(kind: string, name: string | undefined, nameless: string): Item {
  return startOfMessage(name === undefined ? nameless : `${kind} ${name}`);
}

export const projectItem = ({ id, name }: { id: string | undefined; name: string | undefined }) => named("Project", id === undefined ? quotedName(name) : idText(id), "the project");

export const calendarItem = ({ name, objectId }: { name: string | undefined; objectId: P6ObjectId | undefined }) =>
  named("Calendar", quotedName(name) ?? withObjectId(objectId), "a calendar with no name or ObjectId");

export const partOf = (item: Item, part: string) => `${item}, ${part}` as Item;

export type WbsNames = { codes: string | undefined; name: string | undefined; code: string | undefined; objectId: P6ObjectId | undefined };

export const wbsItem = ({ codes, name, code, objectId }: WbsNames) =>
  named("WBS", (codes === undefined ? undefined : idText(codes)) ?? quotedName(name) ?? (code === undefined ? undefined : `with code ${quoted(code)}`) ?? withObjectId(objectId), "a WBS with no code, name or ObjectId");

export type CodeNames = { name: string | undefined; objectId: P6ObjectId | undefined };

export const activityCodeName = ({ name, objectId }: CodeNames) => {
  const known = quotedName(name) ?? withObjectId(objectId);
  return known === undefined ? "an activity code with no name or ObjectId" : `activity code ${known}`;
};

export const activityCodeItem = (code: CodeNames) => startOfMessage(activityCodeName(code));

export function codeValueItem(code: CodeNames | undefined, { value, objectId }: { value: string | undefined; objectId: P6ObjectId | undefined }): Item {
  const known = value === undefined ? withObjectId(objectId) : quoted(value);
  if (code === undefined) return named("Activity code value", known, "an activity code value with no code value or ObjectId");
  return partOf(activityCodeItem(code), known === undefined ? "a value with no code value or ObjectId" : `value ${known}`);
}

export const activityItem = ({ id, name, objectId }: { id: string | undefined; name: string | undefined; objectId: P6ObjectId | undefined }) =>
  named("Activity", id === undefined ? (quotedName(name) ?? withObjectId(objectId)) : idText(id), "an activity with no Activity ID, name or ObjectId");

export function relationshipItem({ predecessor, successor }: { predecessor: string | undefined; successor: string | undefined }): Item {
  const from = predecessor === undefined ? undefined : idText(predecessor);
  const to = successor === undefined ? undefined : idText(successor);
  if (from !== undefined && to !== undefined) return `Relationship ${from} to ${to}` as Item;
  if (to !== undefined) return `Relationship to ${to}` as Item;
  return (from === undefined ? "A relationship" : `Relationship from ${from}`) as Item;
}
