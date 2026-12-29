import type { OUT_OF_SEQUENCE } from "../../src/schema/keywords.ts";
import type { Files } from "./project.ts";

type Options = { outOfSequence?: (typeof OUT_OF_SEQUENCE)[number]; startedEvery?: number; completeEvery?: number; expectedFinishes?: boolean; levelsOfEffort?: boolean };

const ACTIVITIES_PER_FILE = 100;
const FILES_PER_AREA = 10;
const SECOND_LINK = ["SS+2d", "FF", "SF-4h"] as const;

const id = (n: number) => `A${String(n).padStart(6, "0")}`;
const duration = (n: number) => (n % 1000 === 501 ? "2000d" : `${1 + (n % 9)}d${n % 4}h`);

const everyNth = (n: number, every: number | undefined, offset = 0) => every !== undefined && n % every === offset;

const LEVEL_OF_EFFORT_EVERY = 10;
export const OVER_EVERYTHING = "OVERALL";
const isLevelOfEffort = (n: number, { levelsOfEffort }: Options) => everyNth(n, levelsOfEffort ? LEVEL_OF_EFFORT_EVERY : undefined, 5);

function levelOfEffort(n: number): string {
  const linked = n > LEVEL_OF_EFFORT_EVERY ? `, ${id(n - LEVEL_OF_EFFORT_EVERY)} SS+1d, ${id(n - LEVEL_OF_EFFORT_EVERY)} FF` : "";
  return `${id(n)} "Level of effort ${n}" level-of-effort\n    preds ${id(n - 2)} SS, ${id(n - 1)} FF${linked}`;
}

function overEverything(count: number, options: Options): string {
  const links = Array.from({ length: count }, (_, n) => (isLevelOfEffort(n, options) ? [] : [`${id(n)} SS`, `${id(n)} FF`])).flat();
  return `${OVER_EVERYTHING} "Over everything" level-of-effort\n    preds ${links.join(", ")}\n`;
}

function progress(n: number, count: number, { startedEvery, completeEvery, expectedFinishes, levelsOfEffort }: Options): string | undefined {
  if (everyNth(n, startedEvery)) return `    progress started 2027-01-04 ${expectedFinishes ? "expected-finish 2027-03-12" : "remaining 2d"}`;
  if (everyNth(n, completeEvery, 1) || (levelsOfEffort && n < count / 2)) return "    progress complete 2027-01-04 2027-01-15";
  return undefined;
}

function activity(n: number, count: number, options: Options): string {
  if (isLevelOfEffort(n, options)) return levelOfEffort(n);
  const previous = isLevelOfEffort(n - 1, options) ? n - 2 : n - 1;
  const preds = [n > 0 ? `${id(previous)} FS` : undefined, n >= 37 ? `${id(n - 37)} ${SECOND_LINK[n % SECOND_LINK.length]}` : undefined].filter(Boolean);
  return [
    `${id(n)} "Activity ${n}" ${duration(n)}`,
    preds.length > 0 ? `    preds ${preds.join(", ")}` : undefined,
    n % 5 === 0 ? "    calendar 6day" : undefined,
    n % 11 === 0 ? `    codes Phase=P${n % 7} Area="Area ${n % 3}"` : undefined,
    progress(n, count, options),
  ]
    .filter((line) => line !== undefined)
    .join("\n");
}

export function generate(count: number, options: Options = {}): Files {
  const { outOfSequence = "progress-override", startedEvery, completeEvery, levelsOfEffort } = options;
  const dataDate = startedEvery === undefined && completeEvery === undefined && !levelsOfEffort ? "2027-01-04" : "2027-03-01";
  const files: Files = {
    "project.cpm": `project "Generated"\n    id GENERATED\n    start 2027-01-04\n    data-date ${dataDate}\n    calendar 5day\n    out-of-sequence ${outOfSequence}\n`,
    "calendars/5day.cpm": `calendar 5day "Five"\n    hours-per-day 8\n    mon-fri 08:00-12:00 13:00-17:00\n    holiday 2027-05-31\n`,
    "calendars/6day.cpm": `calendar 6day "Six"\n    hours-per-day 10\n    mon-sat 07:00-17:00\n`,
    "codes/Phase.cpm": `code Phase\n${Array.from({ length: 7 }, (_, n) => `    value P${n}\n`).join("")}`,
    "codes/Area.cpm": `code Area\n${Array.from({ length: 3 }, (_, n) => `    value "Area ${n}"\n`).join("")}`,
  };
  for (let file = 0; file * ACTIVITIES_PER_FILE < count; file++) {
    const area = `AREA${Math.floor(file / FILES_PER_AREA)}`;
    const areaLine = file % FILES_PER_AREA === 0 ? `wbs ${area} "Area ${area}"\n` : "";
    const first = file * ACTIVITIES_PER_FILE;
    const activities = Array.from({ length: Math.min(ACTIVITIES_PER_FILE, count - first) }, (_, i) => activity(first + i, count, options));
    files[`areas/${area}/part-${file}.cpm`] = `${areaLine}wbs ${area}.P${file} "Part ${file}"\n\n${activities.join("\n\n")}\n`;
  }
  if (levelsOfEffort) files["areas/overall.cpm"] = overEverything(count, options);
  return files;
}
