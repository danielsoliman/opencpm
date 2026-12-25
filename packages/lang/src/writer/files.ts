import type { WbsPath } from "../schema/ids.ts";
import type { Activity, Calendar, CodeDefinition, Schedule, Source, WbsNode } from "../schema/schedule.ts";

export type Entry = { kind: "wbs"; path: WbsPath; named?: WbsNode } | { kind: "activity"; activity: Activity };

export type PlannedFile = { path: string } & (
  | { kind: "project" }
  | { kind: "calendar"; calendar: Calendar }
  | { kind: "code"; code: CodeDefinition }
  | { kind: "activities"; entries: Entry[] }
);

type ActivityFile = { path: string; entries: Entry[]; firstActivity: number; firstNode: number };

const EXTENSION = ".cpm";
const ROOT = "activities";
const UNSAFE = /[/\\:*?"<>|\u0000-\u001f\u007f]/g;
const NAME_BYTES = 255;

export const safeName = (code: string) => code.replace(UNSAFE, "-").replace(/^[ .]/, "-").replace(/[ .]$/, "-");

const keyOf = (path: readonly string[]) => JSON.stringify(path);
const samePath = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((code, i) => code === b[i]);
const byId = (a: Activity, b: Activity) => (a.id === b.id ? 0 : a.id < b.id ? -1 : 1);
const compareTuples = (a: readonly number[], b: readonly number[]) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! < b[i]! ? -1 : 1;
  return 0;
};
const lowest = (values: Iterable<number>) => {
  let min = Infinity;
  for (const value of values) if (value < min) min = value;
  return min;
};

const utf8Length = (character: string) => {
  const point = character.codePointAt(0) ?? 0;
  return point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
};

function fitted(stem: string, suffix: string): string {
  let budget = NAME_BYTES - [...suffix].reduce((total, character) => total + utf8Length(character), 0);
  let kept = "";
  for (const character of stem) {
    budget -= utf8Length(character);
    if (budget < 0) break;
    kept += character;
  }
  return safeName(kept) + suffix;
}

function fileNameOf(name: string | undefined, path: WbsPath): string {
  return fitted(name === undefined || name.trim() === "" ? path[path.length - 1]! : name, EXTENSION);
}

function suffixed(path: string, n: number): string {
  const folder = path.lastIndexOf("/") + 1;
  return path.slice(0, folder) + fitted(path.slice(folder, -EXTENSION.length), `-${n}${EXTENSION}`);
}

function grouped<T>(map: Map<string, T[]>, key: string, item: T) {
  const group = map.get(key);
  if (group) group.push(item);
  else map.set(key, [item]);
}

const asAMacCompares = (name: string) => name.normalize("NFD").toLowerCase().toUpperCase().normalize("NFD");

function namesOnDisk() {
  const taken = new Set<string>();
  const has = (name: string) => taken.has(asAMacCompares(name));
  return {
    has,
    take(name: string) {
      taken.add(asAMacCompares(name));
      return name;
    },
    claim(name: string, suffixed: (n: number) => string) {
      let candidate = name;
      for (let n = 2; has(candidate); n++) candidate = suffixed(n);
      taken.add(asAMacCompares(candidate));
      return candidate;
    },
  };
}

function siblingNames(paths: readonly WbsPath[]): (path: WbsPath) => string {
  const namesByFolder = new Map<string, { names: ReturnType<typeof namesOnDisk>; byCode: Map<string, string> }>();
  for (const path of paths) {
    path.forEach((code, level) => {
      const folderKey = keyOf(path.slice(0, level));
      let folder = namesByFolder.get(folderKey);
      if (!folder) namesByFolder.set(folderKey, (folder = { names: namesOnDisk(), byCode: new Map() }));
      if (folder.byCode.has(code)) return;
      const name = safeName(code);
      folder.byCode.set(code, folder.names.claim(name, (n) => `${name}-${n}`));
    });
  }
  return (path) => path.map((code, level) => namesByFolder.get(keyOf(path.slice(0, level)))?.byCode.get(code) ?? safeName(code)).join("/");
}

function sourcedEntries(nodes: readonly WbsNode[], activities: readonly Activity[]): Entry[] {
  type Item = { line: number; rank: number } & ({ node: WbsNode } | { activity: Activity });
  const items: Item[] = [
    ...nodes.map((node) => ({ line: node.source?.line ?? 0, rank: 1, node })),
    ...activities.map((activity) => ({ line: activity.source?.line ?? 0, rank: activity.wbs.length === 0 ? 0 : 2, activity })),
  ];
  const order = (item: Item) => [item.rank === 0 ? 0 : 1, item.line, item.rank];
  items.sort((a, b) => compareTuples(order(a), order(b)));

  const entries: Entry[] = [];
  let current: WbsPath = [];
  for (const item of items) {
    if ("node" in item) {
      entries.push({ kind: "wbs", path: item.node.path, named: item.node });
      current = item.node.path;
      continue;
    }
    if (!samePath(item.activity.wbs, current)) {
      entries.push({ kind: "wbs", path: item.activity.wbs });
      current = item.activity.wbs;
    }
    entries.push({ kind: "activity", activity: item.activity });
  }
  return entries;
}

export function planFiles(schedule: Schedule): PlannedFile[] {
  const paths = namesOnDisk();
  const claim = (path: string) => paths.claim(path, (n) => suffixed(path, n));

  const projectSource = schedule.project.source?.file;
  if (projectSource !== undefined) paths.take(projectSource);
  const ownFile = (source: Source | undefined) => (source !== undefined && !paths.has(source.file) ? paths.take(source.file) : undefined);
  const calendarSources = schedule.calendars.map((calendar) => ownFile(calendar.source));
  const codeSources = schedule.codes.map((code) => ownFile(code.source));
  const blocked = new Set([projectSource, ...calendarSources, ...codeSources].filter((file) => file !== undefined).map(asAMacCompares));
  const activityFiles = new Map<string, string>();
  const lookalikes = new Set<string>();
  for (const { source } of [...schedule.wbs, ...schedule.activities]) {
    if (!source || blocked.has(asAMacCompares(source.file)) || activityFiles.has(source.file)) continue;
    if (paths.has(source.file)) lookalikes.add(source.file);
    else activityFiles.set(source.file, paths.take(source.file));
  }
  for (const file of lookalikes) activityFiles.set(file, claim(file));
  const activityFileOf = (source: Source | undefined) => source && activityFiles.get(source.file);

  const activityIndex = new Map(schedule.activities.map((activity, i) => [activity, i]));
  const nodeIndex = new Map(schedule.wbs.map((node, i) => [node, i]));
  const sourced = new Map<string, { nodes: WbsNode[]; activities: Activity[] }>();
  const sourcedFile = (path: string) => {
    let file = sourced.get(path);
    if (!file) sourced.set(path, (file = { nodes: [], activities: [] }));
    return file;
  };

  const unsourcedNodes = new Map<string, WbsNode[]>();
  for (const node of schedule.wbs) {
    const file = activityFileOf(node.source);
    if (file === undefined) grouped(unsourcedNodes, keyOf(node.path), node);
    else sourcedFile(file).nodes.push(node);
  }
  const rootActivities: Activity[] = [];
  const activitiesByPath = new Map<string, Activity[]>();
  for (const activity of schedule.activities) {
    const file = activityFileOf(activity.source);
    if (file !== undefined) sourcedFile(file).activities.push(activity);
    else if (activity.wbs.length === 0) rootActivities.push(activity);
    else grouped(activitiesByPath, keyOf(activity.wbs), activity);
  }

  const project: PlannedFile = { path: projectSource ?? claim("project.cpm"), kind: "project" };
  const calendars: PlannedFile[] = schedule.calendars.map((calendar, i) => ({
    path: calendarSources[i] ?? claim(`calendars/${calendar.id}${EXTENSION}`),
    kind: "calendar",
    calendar,
  }));
  const codes: PlannedFile[] = schedule.codes.map((code, i) => ({
    path: codeSources[i] ?? claim(`codes/${safeName(code.name)}${EXTENSION}`),
    kind: "code",
    code,
  }));

  const first = (activities: readonly Activity[], nodes: readonly WbsNode[]) => ({
    firstActivity: lowest(activities.map((activity) => activityIndex.get(activity) ?? Infinity)),
    firstNode: lowest(nodes.map((node) => nodeIndex.get(node) ?? Infinity)),
  });
  const files: ActivityFile[] = [...sourced].map(([path, { nodes, activities }]) => ({ path, entries: sourcedEntries(nodes, activities), ...first(activities, nodes) }));

  if (rootActivities.length > 0) {
    files.push({ path: claim(`${ROOT}/activities${EXTENSION}`), entries: [...rootActivities].sort(byId).map((activity) => ({ kind: "activity", activity })), ...first(rootActivities, []) });
  }

  const defaultPaths: WbsPath[] = [];
  const seen = new Set<string>();
  for (const path of [...schedule.wbs.map((node) => node.path), ...schedule.activities.map((activity) => activity.wbs)]) {
    const key = keyOf(path);
    if (path.length > 0 && !seen.has(key) && (activitiesByPath.has(key) || unsourcedNodes.has(key))) {
      seen.add(key);
      defaultPaths.push(path);
    }
  }
  const folderPath = siblingNames([...schedule.wbs.map((node) => node.path), ...defaultPaths]);
  const nameByPath = new Map<string, string>();
  for (const node of schedule.wbs) if (!nameByPath.has(keyOf(node.path))) nameByPath.set(keyOf(node.path), node.name);
  for (const path of defaultPaths) {
    const key = keyOf(path);
    const nodes = unsourcedNodes.get(key) ?? [];
    const activities = [...(activitiesByPath.get(key) ?? [])].sort(byId);
    const wbsLines: Entry[] = nodes.length === 0 ? [{ kind: "wbs", path }] : nodes.map((named) => ({ kind: "wbs", path, named }));
    files.push({
      path: claim(`${ROOT}/${folderPath(path)}/${fileNameOf(nameByPath.get(key), path)}`),
      entries: [...wbsLines, ...activities.map((activity): Entry => ({ kind: "activity", activity }))],
      ...first(activities, nodes),
    });
  }

  files.sort((a, b) => compareTuples([a.firstActivity, a.firstNode], [b.firstActivity, b.firstNode]));
  return [project, ...calendars, ...codes, ...files.map(({ path, entries }): PlannedFile => ({ path, kind: "activities", entries }))];
}
