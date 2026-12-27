import { P6_NAMES, type FieldIn, type P6Element, type P6Field } from "./fields.ts";
import type { XmlElement } from "./read.ts";

export type P6Path = string & { readonly brand: "P6Path" };

export const TOP_OF_THE_FILE = "" as P6Path;

export const inside = (place: P6Path, step: string) => (place === TOP_OF_THE_FILE ? step : `${place}.${step}`) as P6Path;

export type Placed<Kind extends P6Element> = { readonly kind: Kind; readonly element: XmlElement; readonly place: P6Path };

export type Field = { readonly name: string; readonly place: P6Path; readonly text: string | undefined };

export const childrenNamed = (element: XmlElement, name: string) => element.children.filter((child) => child.name === name);

const nonEmpty = (value: string | undefined) => (value === "" ? undefined : value);

export const textAsWritten = (element: XmlElement, name: string) => nonEmpty(element.children.find((child) => child.name === name)?.text);

export const text = (element: XmlElement, name: string) => nonEmpty(textAsWritten(element, name)?.trim());

export function listed<Kind extends P6Element>(kind: Kind, holders: readonly XmlElement[], place: P6Path): Placed<Kind>[] {
  const name = kind.slice(kind.lastIndexOf("/") + 1);
  return holders.flatMap((holder) => childrenNamed(holder, name)).map((element, i) => ({ kind, element, place: inside(place, `${name}[${i}]`) }));
}

export function fieldOf<Kind extends P6Element>({ kind, element, place }: Placed<Kind>, name: FieldIn<Kind>, read = text): Field {
  return { name: P6_NAMES[`${kind}/${name}` as P6Field], place: inside(place, name), text: read(element, name) };
}
