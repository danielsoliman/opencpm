import { lengthInP6 } from "@opencpm/lang";
import { firstCharacters } from "./items.ts";

type BeforeNumber = "-" | "_";

export function shortenedIds(ids: readonly string[], longest: number, beforeNumber: BeforeNumber = "-"): ReadonlyMap<string, string> {
  const fits = (id: string) => lengthInP6(id) <= longest;
  const taken = new Set(ids.filter(fits));
  const nextNumber = new Map<string, number>();
  const shortened = new Map<string, string>();
  for (const fullId of new Set(ids)) {
    if (fits(fullId)) continue;
    const start = firstCharacters(fullId, longest);
    let id = start;
    let number = nextNumber.get(start) ?? 2;
    for (; taken.has(id); number++) {
      const ending = `${beforeNumber}${number}`;
      id = `${firstCharacters(start, longest - ending.length)}${ending}`;
    }
    nextNumber.set(start, number);
    taken.add(id);
    shortened.set(fullId, id);
  }
  return shortened;
}
