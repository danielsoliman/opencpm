import { RESERVED_WORDS } from "@opencpm/lang";

const MAX_BASE_LENGTH = 37;

const isReserved = (word: string) => RESERVED_WORDS.some((reserved) => reserved === word);

function slug(name: string): string {
  const s = name
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (s === "") return "cal";
  const prefixed = isReserved(s) || !/^[a-z0-9]/.test(s) ? `cal-${s}` : s;
  return prefixed.slice(0, MAX_BASE_LENGTH);
}

export function calendarIdMaker(): (name: string) => string {
  const used = new Set<string>();
  return (name) => {
    const base = slug(name);
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return id;
  };
}
