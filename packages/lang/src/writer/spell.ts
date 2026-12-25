import { defaultClock, isBareWord, type DateEdge, type PeriodsOn } from "../parser/values.ts";
import { addDays, dateOf, type LocalDateTime } from "../schema/time.ts";
import { formatWorkTime } from "../schema/workTime.ts";

const FIRST_DATE = "0000-01-01";
const ESCAPED: Readonly<Record<string, string>> = { '"': '\\"', "\\": "\\\\", "\n": "\\n", "\t": "\\t" };

export const quote = (text: string) => `"${text.replace(/["\\\n\t]/g, (c) => ESCAPED[c] ?? c)}"`;

export const spellBare = (text: string) => (isBareWord(text) ? text : quote(text));

export const spellPath = (path: readonly string[]) => path.map(spellBare).join(".");

export function spellLag(minutes: number, hoursPerDay: number): string {
  if (minutes === 0) return "";
  return `${minutes < 0 ? "-" : "+"}${formatWorkTime(Math.abs(minutes), hoursPerDay)}`;
}

export function spellMoment(moment: LocalDateTime, edge: DateEdge, periods: PeriodsOn): string {
  const date = dateOf(moment);
  const clock = moment.slice(11);
  const withClock = `${date} ${clock}`;
  if (edge === "finish" && clock === "00:00") {
    if (date === FIRST_DATE) return withClock;
    const dayBefore = addDays(date, -1);
    return defaultClock(edge, periods(dayBefore)) === "24:00" ? dayBefore : withClock;
  }
  return clock === defaultClock(edge, periods(date)) ? date : withClock;
}
