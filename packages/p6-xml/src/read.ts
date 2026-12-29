import { XMLParser, XMLValidator } from "fast-xml-parser";
import {
  DEFAULTS,
  describeValue,
  lengthInP6,
  MAX_LENGTH,
  readShape,
  sortDiagnostics,
  type Diagnostic,
  type LocalDateTime,
  type Schedule,
  type ScheduleInput,
  type Weekday,
} from "@opencpm/lang";
import { calendarIdMaker } from "./calendarIds.ts";
import { clashingCodes, type P6Code } from "./clashes.ts";
import { keepRead, notRead, type NotRead, type ReadPath } from "./fields.ts";
import { activityCodeItem, activityCodeName, activityItem, calendarItem, codeValueItem, firstCharacters, idText, isBlank, partOf, projectItem, quoted, relationshipItem, wbsItem, type Item } from "./items.ts";
import { diagnosticOf, inTheFile, P6FileError, problemAt } from "./p6FileError.ts";
import { childrenNamed, fieldOf, inside, listed, text, textAsWritten, TOP_OF_THE_FILE, type Field, type Placed } from "./place.ts";
import { charactersNotInXml } from "./print.ts";
import {
  ACTIVITY_STATUS,
  ACTIVITY_TYPE,
  CALENDAR_SCOPE,
  CODE_SCOPE,
  CONSTRAINT,
  CRITICAL,
  fromP6,
  LAG_CALENDAR,
  OUT_OF_SEQUENCE,
  RELATIONSHIP_TYPE,
  SECURE,
  SS_LAG_FROM,
  TOTAL_FLOAT,
  WEEKDAY,
} from "./spellings.ts";
import {
  activityCodeNameProblem,
  activityIdProblem,
  calendarNameProblem,
  codeValueProblem,
  colorProblem,
  dateTimeProblem,
  dayProblem,
  descriptionProblem,
  durationProblem,
  hoursPerDayProblem,
  lagProblem,
  maximumLengthProblem,
  notADateInP6,
  notATimeInP6,
  periodFinishProblem,
  periodStartProblem,
  projectIdProblem,
  separatorProblem,
  sequenceNumberProblem,
} from "./values.ts";
import { readWbs, type P6Wbs } from "./wbs.ts";

export type XmlElement = { name: string; text: string; children: XmlElement[] };

/** A P6 ObjectId as the XML holds it. Kept only to report where something came from; OpenCPM links by Activity ID. */
export type P6ObjectId = string & { readonly brand: "P6ObjectId" };

/** Something P6 XML held that the import changed on the way in: a Resource Dependent activity read as Task Dependent, or suspend and resume dates dropped. */
export type RecordedLimitation = "resource-dependent" | "suspend-resume";

/** A CPM issue key, such as `CPM-26`: the issue that tracks something OpenCPM doesn't do yet. */
export type CpmIssue = `CPM-${number}`;

export const LIMITATION_ISSUES: Record<RecordedLimitation, CpmIssue> = {
  "resource-dependent": "CPM-26",
  "suspend-resume": "CPM-27",
};

export const RESOURCE_CALENDARS_ISSUE: CpmIssue = "CPM-80";

const CONSTRAINTS_ISSUE: CpmIssue = "CPM-22";

const HIERARCHICAL_CODES_ISSUE: CpmIssue = "CPM-65";

const RESOURCE_CALENDAR_TYPE = "Resource";

/** The early and late dates P6 stored on an activity when it last calculated, as the XML holds them. An open activity with no early or late date takes its remaining ones, the only dates a P6 Professional export writes for it, when they include a late date: P6 writes remaining early dates on an activity it never calculated too, without late ones. */
export type StoredDates = {
  earlyStart?: LocalDateTime;
  earlyFinish?: LocalDateTime;
  lateStart?: LocalDateTime;
  lateFinish?: LocalDateTime;
};

/** The Remaining and At Completion durations P6 stored on an activity, in work minutes, not rounded. One P6 didn't write, or wrote as something other than a duration, is missing. */
export type StoredDurations = { remaining?: number; atCompletion?: number };

/** What the import kept about one activity beyond the `Schedule`: its ObjectId, its recorded limitations, its stored dates and its stored durations. */
export type P6Activity = { objectId: P6ObjectId; limitations: RecordedLimitation[]; stored: StoredDates; durations: StoredDurations };

/** A project, WBS or activity name the import cut because it was longer than P6 Professional holds, as Primavera Cloud allows: what it names, by project ID, WBS path or Activity ID, the full name P6 XML held, and how many of its characters the `Schedule` keeps. */
export type ShortenedName = { of: "project" | "wbs" | "activity"; id: string; fullName: string; keptLength: number };

/** An Expected Finish date the import left out, by Activity ID, and why. `option-off`: P6 wasn't using Expected Finish dates, so every date in the file is left out for this reason. `complete`: the activity or milestone is complete. `level-of-effort`: a level of effort can't have one. `as-late-as-possible`: P6 ignores the date on an As Late As Possible activity or milestone. */
export type ExpectedFinishLeftOut = { id: string; date: LocalDateTime; reason: "option-off" | "complete" | "level-of-effort" | "as-late-as-possible" };

/** A constraint the import left out because it's on a level of effort, by Activity ID: P6's own name for it, such as `Start On or After`, and its date when it has one. */
export type ConstraintLeftOut = { id: string; constraint: string; date?: LocalDateTime };

/** A P6 XML file, imported: the `Schedule`, the names it cut to P6 Professional's limits, the names of the Resource calendars it left out, what it kept about each activity by Activity ID, the Expected Finish dates it left out by Activity ID, the constraints on levels of effort it left out by Activity ID, primary before secondary, and `notRead`, the count of every element it didn't bring in. */
export type P6Read = {
  schedule: Schedule;
  shortenedNames: readonly ShortenedName[];
  resourceCalendars: readonly string[];
  activities: ReadonlyMap<string, P6Activity>;
  expectedFinishesLeftOut: readonly ExpectedFinishLeftOut[];
  constraintsLeftOut: readonly ConstraintLeftOut[];
  notRead: NotRead;
};

/** What `importP6Xml` returns: `read` with no diagnostics, or no `read` and the diagnostics that stopped the import. */
export type ImportResult = { read: P6Read; diagnostics: [] } | { read?: never; diagnostics: Diagnostic[] };

type OrderedNode = { [name: string]: OrderedNode[] | string };

const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: true,
  ignoreDeclaration: true,
  removeNSPrefix: true,
  trimValues: false,
  parseTagValue: false,
  htmlEntities: true,
});

function toElement(name: string, nodes: OrderedNode[]): XmlElement {
  const children: XmlElement[] = [];
  let text = "";
  for (const node of nodes) {
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === "string") text += value;
      else children.push(toElement(key, value));
    }
  }
  return { name, text: children.length > 0 ? "" : text, children };
}

function parseNodes(xml: string): OrderedNode[] {
  try {
    return parser.parse(xml) as OrderedNode[];
  } catch (error) {
    throw new P6FileError(inTheFile(error instanceof Error ? error.message : String(error)));
  }
}

const COMMENT = String.raw`<!--[^]*?-->`;
const CDATA = String.raw`<!\[CDATA\[[^]*?\]\]>`;
const INSTRUCTION = String.raw`<\?[\p{L}_:][^]*?\?>`;
const QUOTED = `"[^"]*"|'[^']*'`;
const TAG = `<[^!?<>](?:[^<>"']|${QUOTED})*>`;
const DECLARATION = `<!(?!--)(?:[^<>"']|${QUOTED})*>`;
const DOCTYPE = String.raw`<!DOCTYPE(?:[^[<>"']|${QUOTED})*(?:\[(?:[^\]<>"']|${QUOTED}|${COMMENT}|${DECLARATION})*\]\s*)?>`;

const BEFORE_ROOT = new RegExp(String.raw`^(?:\s|${COMMENT}|${INSTRUCTION})*(?<doctype>${DOCTYPE})?`, "u");
const MARKUP = new RegExp([COMMENT, CDATA, INSTRUCTION, TAG].join("|"), "gu");

const hasStrayMarkup = (root: string) => root.replace(MARKUP, "").includes("<");

const withoutInstructions = (root: string) => root.replace(MARKUP, (markup) => (markup.startsWith("<?") ? "" : markup));

const withoutPlainText = (root: string) => root.replace(MARKUP, (markup) => (/^<[!?]/.test(markup) ? "" : markup));

const NUMBER_CODE = /&#(x?)([\da-f]+);/gi;
const LAST_CODE_POINT = 0x10ffff;

function isInXml(codePoint: number): boolean {
  return codePoint <= LAST_CODE_POINT && charactersNotInXml(String.fromCodePoint(codePoint)).length === 0;
}

function codeNotInXml(text: string): string | undefined {
  return [...text.matchAll(NUMBER_CODE)].find(([, hex, digits = ""]) => !isInXml(parseInt(digits, hex ? 16 : 10)))?.[0];
}

export function parseXml(xml: string): XmlElement {
  const before = BEFORE_ROOT.exec(xml);
  const root = xml.slice(before?.[0].length);
  if (XMLValidator.validate(root) !== true || hasStrayMarkup(root)) throw new P6FileError(inTheFile("This P6 XML file is incomplete or damaged. Export it from P6 again."));
  const badCode = codeNotInXml(root) && codeNotInXml(withoutPlainText(root));
  if (badCode) throw new P6FileError(inTheFile(`This P6 XML file holds ${badCode}, a number code for a character XML doesn't allow. Remove it from the file, or export the file from P6 again.`));
  const top = toElement("", parseNodes((before?.groups?.["doctype"] ?? "") + withoutInstructions(root))).children;
  if (top.length !== 1 || !top[0]) throw new P6FileError(inTheFile("This isn't a P6 XML file. Export the project from P6 as XML."));
  return top[0];
}

function stop(item: Item, field: Field, wrong: string): never {
  throw new P6FileError(problemAt(item, field, wrong));
}

const needed = (item: Item, field: Field, whenMissing = `it has no ${field.name}`): string => field.text ?? stop(item, field, whenMissing);

type OutsideTheRules = Diagnostic[];

function check(outsideTheRules: OutsideTheRules, item: Item, field: Field, wrong: string | undefined) {
  if (wrong !== undefined) outsideTheRules.push(diagnosticOf("C0801", problemAt(item, field, wrong)));
}

const EXPORT_AGAIN = "Export the project from P6 again.";

const neededObjectId = (item: Item, field: Field) => needed(item, field, `it has no ${field.name}. ${EXPORT_AGAIN}`) as P6ObjectId;

const wordFor = <Word extends string>(table: Readonly<Record<Word, string>>, item: Item, field: Field, spelling: string) =>
  fromP6(table, spelling, () => problemAt(item, field, `OpenCPM doesn't know the ${field.name} ${quoted(spelling)}`));

const settingFor = <Word extends string>(table: Readonly<Record<Word, string>>, item: Item, field: Field, spelling: string) =>
  fromP6(table, spelling, () => problemAt(item, field, `OpenCPM doesn't know the setting ${quoted(spelling)} for "${field.name}"`));

const notInThisFile = (what: string, objectId: P6ObjectId) => `${what} isn't in this file (ObjectId ${idText(objectId)}). ${EXPORT_AGAIN}`;

const objectIdAt = (element: XmlElement, name: string) => text(element, name) as P6ObjectId | undefined;

const P6_DATE_TIME = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(:\d{2})?$/;

function p6DateTime(item: Item, field: Field, written: string, name = field.name): LocalDateTime {
  const match = P6_DATE_TIME.exec(written);
  return (match?.[1] ?? stop(item, field, notADateInP6(name, written))) as LocalDateTime;
}

type WrittenDate = { field: Field; written: string; at: LocalDateTime };

const dateIn = (item: Item, field: Field): WrittenDate | undefined => (field.text === undefined ? undefined : { field, written: field.text, at: p6DateTime(item, field, field.text) });

function realDate(outsideTheRules: OutsideTheRules, item: Item, { field, written, at }: WrittenDate): LocalDateTime {
  check(outsideTheRules, item, field, dateTimeProblem(field.name, written, at));
  return at;
}

const minutesFromHours = (raw: string) => Math.round(Number(raw) * 60);

type NumberProblem = (name: string, text: string, value: number) => string | undefined;

type Found = { diagnostics: Diagnostic[]; outsideTheRules: OutsideTheRules };

function neededMinutes({ diagnostics, outsideTheRules }: Found, item: Item, field: Field, problem: NumberProblem): number {
  if (field.text === undefined) {
    diagnostics.push(diagnosticOf("C0801", problemAt(item, field, `it has no ${field.name}`)));
    return Number.NaN;
  }
  const minutes = minutesFromHours(field.text);
  check(outsideTheRules, item, field, problem(field.name, field.text, minutes));
  return minutes;
}

function clock(item: Item, field: Field, written: string): string {
  const match = /^(\d{2}):(\d{2})/.exec(written);
  if (!match?.[1] || !match[2]) stop(item, field, notATimeInP6(field.name, written));
  return `${match[1]}:${match[2]}`;
}

function minuteAfter(time: string): string {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  const end = hours * 60 + minutes + 1;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(end / 60))}:${pad(end % 60)}`;
}

type PlacedWorkTime = Placed<"Calendar/StandardWorkWeek/StandardWorkHours/WorkTime"> | Placed<"Calendar/HolidayOrExceptions/HolidayOrException/WorkTime">;

function periodsOf(workTimes: readonly PlacedWorkTime[], item: Item, outsideTheRules: OutsideTheRules) {
  return workTimes.flatMap((workTime) => {
    const start = fieldOf(workTime, "Start");
    const finish = fieldOf(workTime, "Finish");
    if (start.text === undefined || finish.text === undefined) return [];
    const period = { start: clock(item, start, start.text), end: minuteAfter(clock(item, finish, finish.text)) };
    check(outsideTheRules, item, start, periodStartProblem(start.name, start.text, period.start));
    check(outsideTheRules, item, finish, periodFinishProblem(finish.name, finish.text, period.end));
    return [period];
  });
}

function optionalNumber(outsideTheRules: OutsideTheRules, item: Item, field: Field, problem: NumberProblem): number | undefined {
  if (field.text === undefined) return undefined;
  const value = Number(field.text);
  check(outsideTheRules, item, field, problem(field.name, field.text, value));
  return value;
}

const sequenceNumberOf = (placed: Placed<"Project/WBS"> | Placed<"ActivityCodeType"> | Placed<"ActivityCode">, item: Item, outsideTheRules: OutsideTheRules) =>
  optionalNumber(outsideTheRules, item, fieldOf(placed, "SequenceNumber"), sequenceNumberProblem);

const LONGEST_NAME = { project: MAX_LENGTH.projectName, wbs: MAX_LENGTH.wbsName, activity: MAX_LENGTH.activityName } as const satisfies Record<ShortenedName["of"], number>;

type NameReader = (fullName: string, of: ShortenedName["of"], id: string) => string;

function nameReader(): { nameOf: NameReader; shortenedNames: ShortenedName[] } {
  const shortenedNames: ShortenedName[] = [];
  const nameOf: NameReader = (fullName, of, id) => {
    if (lengthInP6(fullName) <= LONGEST_NAME[of]) return fullName;
    const kept = firstCharacters(fullName, LONGEST_NAME[of]);
    shortenedNames.push({ of, id, fullName, keptLength: lengthInP6(kept) });
    return kept;
  };
  return { nameOf, shortenedNames };
}

type CalendarInput = ScheduleInput["calendars"][number];

type PlacedCalendar = Placed<"Calendar">;

const itemOfCalendar = ({ element }: PlacedCalendar) => calendarItem({ name: textAsWritten(element, "Name"), objectId: objectIdAt(element, "ObjectId") });

type WorkDay = { periods: ReturnType<typeof periodsOf>; outsideTheRules: OutsideTheRules };

function workWeek(calendar: PlacedCalendar, item: Item, outsideTheRules: OutsideTheRules): CalendarInput["week"] {
  const days = new Map<Weekday, WorkDay>();
  const firstWeek = childrenNamed(calendar.element, "StandardWorkWeek").slice(0, 1);
  for (const hours of listed("Calendar/StandardWorkWeek/StandardWorkHours", firstWeek, inside(calendar.place, "StandardWorkWeek"))) {
    const field = fieldOf(hours, "DayOfWeek");
    const name = needed(item, field, "a day in its work week has no name");
    const day = wordFor(WEEKDAY, item, field, name);
    const workTimes = listed("Calendar/StandardWorkWeek/StandardWorkHours/WorkTime", [hours.element], hours.place);
    const ofThisDay: OutsideTheRules = [];
    days.set(day, { periods: periodsOf(workTimes, partOf(item, name), ofThisDay), outsideTheRules: ofThisDay });
  }
  for (const day of days.values()) for (const problem of day.outsideTheRules) outsideTheRules.push(problem);
  return Object.fromEntries([...days].map(([day, { periods }]) => [day, periods]));
}

function calendarException(exception: Placed<"Calendar/HolidayOrExceptions/HolidayOrException">, item: Item, outsideTheRules: OutsideTheRules): NonNullable<CalendarInput["exceptions"]>[number] {
  const field = fieldOf(exception, "Date");
  const written = needed(item, field, "an exception has no date");
  const name = `the ${field.name}`;
  const date = p6DateTime(item, field, written, name).slice(0, 10);
  check(outsideTheRules, item, field, dayProblem(name, written, date));
  const workTimes = listed("Calendar/HolidayOrExceptions/HolidayOrException/WorkTime", [exception.element], exception.place);
  const [first, ...rest] = periodsOf(workTimes, partOf(item, `exception ${date}`), outsideTheRules);
  return first ? { date, kind: "work", periods: [first, ...rest] } : { date, kind: "holiday" };
}

function calendarInput(calendar: PlacedCalendar, id: string, outsideTheRules: OutsideTheRules): CalendarInput {
  const { element, place } = calendar;
  const item = itemOfCalendar(calendar);
  const name = fieldOf(calendar, "Name", textAsWritten);
  if (name.text !== undefined) check(outsideTheRules, item, name, calendarNameProblem(name.name, name.text));
  const week = workWeek(calendar, item, outsideTheRules);
  const exceptions = listed("Calendar/HolidayOrExceptions/HolidayOrException", childrenNamed(element, "HolidayOrExceptions"), inside(place, "HolidayOrExceptions")).map((exception) =>
    calendarException(exception, item, outsideTheRules),
  );
  const type = fieldOf(calendar, "Type");
  const scope = type.text === undefined ? undefined : wordFor(CALENDAR_SCOPE, item, type, type.text);
  const hoursField = fieldOf(calendar, "HoursPerDay");
  const hours = needed(item, hoursField);
  const hoursPerDay = Number(hours);
  check(outsideTheRules, item, hoursField, hoursPerDayProblem(hoursField.name, hours, hoursPerDay));
  return { id, name: name.text ?? "", ...(scope === undefined ? {} : { scope }), hoursPerDay, week, exceptions };
}

type CodeInput = NonNullable<ScheduleInput["codes"]>[number];
type CodeValueInput = NonNullable<CodeInput["values"]>[number];

type ReadCode = P6Code & { input: Omit<CodeInput, "values">; values: CodeValueInput[]; outsideTheRules: OutsideTheRules };

function readCode(placed: Placed<"ActivityCodeType">): ReadCode & { objectId: P6ObjectId } {
  const nameField = fieldOf(placed, "Name", textAsWritten);
  const names = { name: nameField.text, objectId: objectIdAt(placed.element, "ObjectId") };
  const item = activityCodeItem(names);
  const objectId = neededObjectId(item, fieldOf(placed, "ObjectId"));
  const outsideTheRules: OutsideTheRules = [];
  const name = needed(item, nameField);
  check(outsideTheRules, item, nameField, activityCodeNameProblem(nameField.name, name));
  const scope = fieldOf(placed, "Scope");
  const maxLength = optionalNumber(outsideTheRules, item, fieldOf(placed, "Length"), maximumLengthProblem);
  const secure = fieldOf(placed, "IsSecureCode");
  const sortOrder = sequenceNumberOf(placed, item, outsideTheRules);
  const input = {
    name,
    ...(scope.text === undefined ? {} : { scope: wordFor(CODE_SCOPE, item, scope, scope.text) }),
    ...(maxLength === undefined ? {} : { maxLength }),
    ...(secure.text === undefined ? {} : { secure: settingFor(SECURE, item, secure, secure.text) === "yes" }),
    ...(sortOrder === undefined ? {} : { sortOrder }),
  };
  return { objectId, placed, names, input, values: [], placedValues: [], outsideTheRules };
}

function codeValueInput(placed: Placed<"ActivityCode">, item: Item, outsideTheRules: OutsideTheRules): CodeValueInput {
  const valueField = fieldOf(placed, "CodeValue", textAsWritten);
  const value = needed(item, valueField);
  const parent = fieldOf(placed, "ParentObjectId");
  if (parent.text !== undefined) stop(item, parent, `it sits under another value, which isn't in OpenCPM yet (${HIERARCHICAL_CODES_ISSUE})`);
  check(outsideTheRules, item, valueField, codeValueProblem(valueField.name, value));
  const description = fieldOf(placed, "Description", textAsWritten);
  if (description.text !== undefined) check(outsideTheRules, item, description, descriptionProblem(description.name, description.text));
  const sortOrder = sequenceNumberOf(placed, item, outsideTheRules);
  const colorField = fieldOf(placed, "Color");
  const color = colorField.text?.replace(/^#/, "");
  if (colorField.text !== undefined && color) check(outsideTheRules, item, colorField, colorProblem(colorField.name, colorField.text, color));
  return {
    value,
    ...(description.text === undefined ? {} : { description: description.text }),
    ...(sortOrder === undefined ? {} : { sortOrder }),
    ...(color ? { color } : {}),
  };
}

const CRITICAL_FLOAT_HOURS_WHEN_ABSENT = "0";

const MANDATORY_CONSTRAINTS = new Set(["Mandatory Start", "Mandatory Finish"]);

type ScheduleOption = ReadPath extends infer Path ? (Path extends `Project/ScheduleOptions/${infer Field}` ? Field : never) : never;

type ProjectPart = { project: Placed<"Project">; item: Item; outsideTheRules: OutsideTheRules };

function projectDate({ project, item, outsideTheRules }: ProjectPart, name: "PlannedStartDate" | "DataDate" | "MustFinishByDate"): LocalDateTime | undefined {
  const date = dateIn(item, fieldOf(project, name));
  return date && realDate(outsideTheRules, item, date);
}

function neededProjectDate(part: ProjectPart, name: "PlannedStartDate" | "DataDate"): LocalDateTime {
  const field = fieldOf(part.project, name);
  return projectDate(part, name) ?? stop(part.item, field, `it has no ${field.name}`);
}

function scheduleOption(project: Placed<"Project">, name: ScheduleOption): Field {
  const [block] = childrenNamed(project.element, "ScheduleOptions");
  const inTheBlock = block && fieldOf({ kind: "Project", element: block, place: inside(project.place, "ScheduleOptions") }, name);
  return inTheBlock?.text === undefined ? fieldOf(project, name) : inTheBlock;
}

function optionsInput({ project, item, outsideTheRules }: ProjectPart): ScheduleInput["project"]["options"] {
  const neededSetting = <Word extends string>(table: Readonly<Record<Word, string>>, name: ScheduleOption) => {
    const field = scheduleOption(project, name);
    return settingFor(table, item, field, needed(item, field, `it has no setting for "${field.name}"`));
  };
  const setting = <Word extends string>(table: Readonly<Record<Word, string>>, name: ScheduleOption) => {
    const field = scheduleOption(project, name);
    return field.text === undefined ? undefined : settingFor(table, item, field, field.text);
  };
  const criticalFloat = () => {
    const field = fieldOf(project, "CriticalActivityFloatLimit");
    const hours = field.text ?? CRITICAL_FLOAT_HOURS_WHEN_ABSENT;
    const threshold = minutesFromHours(hours);
    check(outsideTheRules, item, field, durationProblem(field.name, hours, threshold));
    return threshold;
  };

  const criticalKind = neededSetting(CRITICAL, "CriticalActivityPathType");
  const critical = criticalKind === "longest-path" ? { kind: criticalKind } : { kind: criticalKind, threshold: criticalFloat() };
  const outOfSequence = neededSetting(OUT_OF_SEQUENCE, "OutOfSequenceScheduleType");
  const lagCalendar = setting(LAG_CALENDAR, "RelationshipLagCalendar");
  const ssLagFrom = setting(SS_LAG_FROM, "StartToStartLagCalculationType");
  const totalFloat = setting(TOTAL_FLOAT, "ComputeTotalFloatType");
  return {
    outOfSequence,
    ...(lagCalendar === undefined ? {} : { lagCalendar }),
    ...(ssLagFrom === undefined ? {} : { ssLagFrom }),
    ...(totalFloat === undefined ? {} : { totalFloat }),
    critical,
    openEndsCritical: scheduleOption(project, "MakeOpenEndedActivitiesCritical").text === "1",
  };
}

type ActivityInput = ScheduleInput["activities"][number];

type PlacedActivity = Placed<"Project/Activity">;

const itemOfActivity = ({ element }: PlacedActivity) => activityItem({ id: text(element, "Id"), name: textAsWritten(element, "Name"), objectId: objectIdAt(element, "ObjectId") });

type PlacedAssignedCode = Placed<"Project/Activity/Code">;

const usesExpectedFinishes = (project: Placed<"Project">) => ["1", undefined].includes(scheduleOption(project, "UseExpectedFinishDates").text);

type ActivityContext = Found & {
  usesExpectedFinishes: boolean;
  nameOf: NameReader;
  calendarIdOf: (item: Item, field: Field) => string;
  wbsOf: (item: Item, field: Field) => string[];
  codeOf: (item: Item, code: PlacedAssignedCode) => { type: string; value: string };
  predecessorsOf: (objectId: P6ObjectId) => ActivityInput["predecessors"];
};

function constraintOf(activity: PlacedActivity, item: Item, { diagnostics, outsideTheRules }: ActivityContext): ActivityInput["constraint"] {
  const secondary = fieldOf(activity, "SecondaryConstraintType");
  if (secondary.text !== undefined) {
    diagnostics.push(diagnosticOf("C0901", problemAt(item, secondary, `it has a ${secondary.name}, ${quoted(secondary.text)}, which isn't in OpenCPM yet (${CONSTRAINTS_ISSUE})`)));
  }
  const primary = fieldOf(activity, "PrimaryConstraintType");
  if (primary.text === undefined) return undefined;
  if (MANDATORY_CONSTRAINTS.has(primary.text)) {
    diagnostics.push(diagnosticOf("C0902", problemAt(item, primary, `${primary.text} isn't in OpenCPM yet (${CONSTRAINTS_ISSUE})`)));
    return undefined;
  }
  const kind = wordFor(CONSTRAINT, item, primary, primary.text);
  if (kind === "as-late-as-possible") return { kind };
  const field = fieldOf(activity, "PrimaryConstraintDate");
  return { kind, at: realDate(outsideTheRules, item, dateIn(item, field) ?? stop(item, field, `its constraint, ${primary.text}, has no date`)) };
}

function constraintsOn(id: string, levelOfEffort: PlacedActivity, { outsideTheRules }: ActivityContext): ConstraintLeftOut[] {
  const item = itemOfActivity(levelOfEffort);
  return (["Primary", "Secondary"] as const).flatMap((which) => {
    const constraint = fieldOf(levelOfEffort, `${which}ConstraintType`).text;
    if (constraint === undefined) return [];
    const date = dateIn(item, fieldOf(levelOfEffort, `${which}ConstraintDate`));
    return [{ id, constraint, ...(date && { date: realDate(outsideTheRules, item, date) }) }];
  });
}

function whyLeftOut({ kind, progress, constraint }: ActivityInput, usesExpectedFinishes: boolean): ExpectedFinishLeftOut["reason"] | undefined {
  if (!usesExpectedFinishes) return "option-off";
  if (kind === "level-of-effort") return kind;
  if (progress?.status === "complete") return "complete";
  return constraint?.kind === "as-late-as-possible" ? constraint.kind : undefined;
}

type ReadActivity = { input: ActivityInput; record: P6Activity; expectedFinishesLeftOut: ExpectedFinishLeftOut[]; constraintsLeftOut: ConstraintLeftOut[] };

function readActivity(activity: PlacedActivity, context: ActivityContext): ReadActivity {
  const item = itemOfActivity(activity);
  const written = dateIn(item, fieldOf(activity, "ExpectedFinishDate"));
  const date = written && realDate(context.outsideTheRules, item, written);
  const input = activityInput(activity, context.usesExpectedFinishes ? date : undefined, context);
  const reason = date && whyLeftOut(input, context.usesExpectedFinishes);
  return {
    input,
    record: recordOf(activity),
    expectedFinishesLeftOut: reason ? [{ id: input.id, date, reason }] : [],
    constraintsLeftOut: input.kind === "level-of-effort" ? constraintsOn(input.id, activity, context) : [],
  };
}

function activityInput(activity: PlacedActivity, expectedFinishInTheFile: LocalDateTime | undefined, context: ActivityContext): ActivityInput {
  const { element, place } = activity;
  const { outsideTheRules } = context;
  const item = itemOfActivity(activity);
  const idField = fieldOf(activity, "Id");
  const id = needed(item, idField);
  check(outsideTheRules, item, idField, activityIdProblem(idField.name, id));
  const minutesOf = (name: "PlannedDuration" | "RemainingDuration") => neededMinutes(context, item, fieldOf(activity, name), durationProblem);
  const statusField = fieldOf(activity, "Status");
  const statusText = needed(item, statusField);
  const typeField = fieldOf(activity, "Type");
  const typeText = needed(item, typeField);
  const startField = fieldOf(activity, "ActualStartDate");
  const finishField = fieldOf(activity, "ActualFinishDate");
  const actualStart = dateIn(item, startField);
  const actualFinish = dateIn(item, finishField);
  const used = (date: WrittenDate | undefined, field: Field) => realDate(outsideTheRules, item, date ?? stop(item, field, `it's ${statusText} and has no ${field.name}`));
  const constraint = typeText === ACTIVITY_TYPE["level-of-effort"] ? undefined : constraintOf(activity, item, context);
  const constrained = constraint ? { constraint } : {};
  const expectedFinish = constraint?.kind === "as-late-as-possible" ? undefined : expectedFinishInTheFile;
  const common = {
    id,
    name: context.nameOf(textAsWritten(element, "Name") ?? "", "activity", id),
    wbs: context.wbsOf(item, fieldOf(activity, "WBSObjectId")),
    calendar: context.calendarIdOf(item, fieldOf(activity, "CalendarObjectId")),
    predecessors: context.predecessorsOf(neededObjectId(item, fieldOf(activity, "ObjectId"))),
    codes: listed("Project/Activity/Code", [element], place).map((code) => context.codeOf(item, code)),
  };

  const toCome = () => ({ status: "not-started" as const, ...(expectedFinish === undefined ? {} : { expectedFinish }) });
  const done = () => ({ status: "complete" as const, actualStart: used(actualStart, startField), actualFinish: used(actualFinish, finishField) });

  if (typeText === "WBS Summary") stop(item, typeField, "it's a WBS Summary activity, which OpenCPM doesn't have. OpenCPM rolls up every WBS by itself.");
  const type = typeText === "Resource Dependent" ? "activity" : wordFor(ACTIVITY_TYPE, item, typeField, typeText);
  const status = wordFor(ACTIVITY_STATUS, item, statusField, statusText);

  switch (type) {
    case "activity": {
      const duration = minutesOf("PlannedDuration");
      const workLeft = () => (expectedFinish === undefined ? { remaining: minutesOf("RemainingDuration") } : { expectedFinish });
      const progress = status === "not-started" ? toCome() : status === "in-progress" ? { status, actualStart: used(actualStart, startField), ...workLeft() } : done();
      return { ...common, ...constrained, kind: "activity", duration, progress };
    }
    case "milestone start":
    case "milestone finish": {
      if (status === "in-progress") stop(item, statusField, `a milestone can't be ${statusText}`);
      const edge = type === "milestone start" ? "start" : "finish";
      const actual = () => (edge === "start" ? used(actualStart ?? actualFinish, startField) : used(actualFinish ?? actualStart, finishField));
      const progress = status === "not-started" ? toCome() : { status, at: actual() };
      return { ...common, ...constrained, kind: "milestone", edge, progress };
    }
    case "level-of-effort": {
      const progress = status === "not-started" ? { status } : status === "in-progress" ? { status, actualStart: used(actualStart, startField) } : done();
      return { ...common, kind: "level-of-effort", progress };
    }
  }
}

function recordOf(activity: PlacedActivity): P6Activity {
  const { element } = activity;
  const item = itemOfActivity(activity);
  const limitations: RecordedLimitation[] = [];
  if (text(element, "Type") === "Resource Dependent") limitations.push("resource-dependent");
  if (text(element, "SuspendDate") !== undefined || text(element, "ResumeDate") !== undefined) limitations.push("suspend-resume");
  const current = storedDates(activity, item, "");
  const remaining = storedDates(activity, item, "Remaining");
  const open = text(element, "Status") !== ACTIVITY_STATUS.complete;
  const calculatedByP6 = remaining.lateStart !== undefined || remaining.lateFinish !== undefined;
  const stored = open && calculatedByP6 && Object.keys(current).length === 0 ? remaining : current;
  return { objectId: neededObjectId(item, fieldOf(activity, "ObjectId")), limitations, stored, durations: storedDurations(activity) };
}

const STORED_DATE_ELEMENTS = [
  ["earlyStart", "EarlyStartDate"],
  ["earlyFinish", "EarlyFinishDate"],
  ["lateStart", "LateStartDate"],
  ["lateFinish", "LateFinishDate"],
] as const satisfies readonly (readonly [keyof StoredDates, string])[];

function storedDates(activity: PlacedActivity, item: Item, prefix: "" | "Remaining"): StoredDates {
  const stored: StoredDates = {};
  for (const [key, name] of STORED_DATE_ELEMENTS) {
    const date = dateIn(item, fieldOf(activity, `${prefix}${name}`));
    if (date) stored[key] = date.at;
  }
  return stored;
}

const STORED_DURATION_ELEMENTS = [
  ["remaining", "RemainingDuration"],
  ["atCompletion", "AtCompletionDuration"],
] as const satisfies readonly (readonly [keyof StoredDurations, string])[];

function storedDurations(activity: PlacedActivity): StoredDurations {
  const durations: StoredDurations = {};
  for (const [key, name] of STORED_DURATION_ELEMENTS) {
    const { text: hours } = fieldOf(activity, name);
    if (hours === undefined) continue;
    const minutes = Number(hours) * 60;
    if (Number.isFinite(minutes) && minutes >= 0) durations[key] = minutes;
  }
  return durations;
}

function linksTwoProjects(relationship: XmlElement): boolean {
  const predecessor = objectIdAt(relationship, "PredecessorProjectObjectId");
  const successor = objectIdAt(relationship, "SuccessorProjectObjectId");
  return predecessor !== undefined && successor !== undefined && predecessor !== successor;
}

function importProject(xml: string): ImportResult {
  const original = parseXml(xml);
  const root = keepRead(original);
  const projects = childrenNamed(root, "Project");
  const [project] = projects;
  if (!project) throw new P6FileError(inTheFile("This file holds no P6 project. Export the project from P6 as XML."));
  if (projects.length > 1) throw new P6FileError(inTheFile(`This file holds ${projects.length} projects, and OpenCPM imports one at a time. Export one project from P6.`));
  const placedProject: Placed<"Project"> = { kind: "Project", element: project, place: inside(TOP_OF_THE_FILE, "Project") };
  const idField = fieldOf(placedProject, "Id");
  const item = projectItem({ id: idField.text, name: textAsWritten(project, "Name") });
  const id = needed(item, idField);
  const badId = projectIdProblem(id);
  if (badId !== undefined) stop(item, idField, badId);
  const diagnostics: Diagnostic[] = [];
  const outsideTheRules: OutsideTheRules = [];
  const projectPart: ProjectPart = { project: placedProject, item, outsideTheRules };

  const topThenProject = <Kind extends "Calendar" | "ActivityCodeType" | "ActivityCode">(kind: Kind) => [...listed(kind, [root], TOP_OF_THE_FILE), ...listed(kind, [project], placedProject.place)];

  const allCalendars = topThenProject("Calendar");
  const isResource = ({ element }: PlacedCalendar) => text(element, "Type") === RESOURCE_CALENDAR_TYPE;
  const objectIdOfCalendar = (calendar: PlacedCalendar) => neededObjectId(itemOfCalendar(calendar), fieldOf(calendar, "ObjectId"));
  const resourceCalendarNames = new Map(allCalendars.filter(isResource).map((calendar) => [objectIdOfCalendar(calendar), textAsWritten(calendar.element, "Name") ?? ""]));
  const nextCalendarId = calendarIdMaker();
  const calendars = allCalendars
    .filter((calendar) => !isResource(calendar))
    .map((calendar) => ({
      calendar,
      objectId: objectIdOfCalendar(calendar),
      id: nextCalendarId(textAsWritten(calendar.element, "Name") ?? ""),
    }));
  const calendarIdByObjectId = new Map(calendars.map((calendar) => [calendar.objectId, calendar.id]));
  const calendarIdOf = (item: Item, field: Field): string => {
    const objectId = needed(item, field) as P6ObjectId;
    const id = calendarIdByObjectId.get(objectId);
    if (id !== undefined) return id;
    const resource = resourceCalendarNames.get(objectId);
    if (resource === undefined) return stop(item, field, notInThisFile(`its ${field.name}`, objectId));
    return stop(item, field, `its ${field.name} ${isBlank(resource) ? `(ObjectId ${idText(objectId)})` : quoted(resource)} is a Resource calendar, which isn't in OpenCPM yet (${RESOURCE_CALENDARS_ISSUE})`);
  };

  const separatorField = fieldOf(placedProject, "WBSCodeSeparator");
  const separator = separatorField.text ?? DEFAULTS.wbsSeparator;
  check(outsideTheRules, item, separatorField, separatorProblem(separatorField.name, separator));
  const wbsNodes = listed("Project/WBS", [project], placedProject.place).map((placed): P6Wbs => {
    const { element } = placed;
    const parent = objectIdAt(element, "ParentObjectId");
    const code = textAsWritten(element, "Code");
    const name = textAsWritten(element, "Name") ?? "";
    const objectId = neededObjectId(wbsItem({ codes: undefined, name, code, objectId: undefined }), fieldOf(placed, "ObjectId"));
    return { placed, objectId, ...(parent === undefined ? {} : { parent }), ...(code === undefined ? {} : { code }), name };
  });
  const wbs = readWbs(wbsNodes, separator);
  for (const problem of wbs.separatorsInCodes) diagnostics.push(problem);
  for (const problem of wbs.outsideTheRules) outsideTheRules.push(problem);
  const { nameOf, shortenedNames } = nameReader();
  const projectName = nameOf(textAsWritten(project, "Name") ?? "", "project", id);
  const wbsInput = wbsNodes.map((node) => {
    const path = wbs.paths.get(node.objectId) ?? [];
    const sortOrder = sequenceNumberOf(node.placed, wbs.itemOf(node), outsideTheRules);
    return { path, name: nameOf(node.name, "wbs", path.join(".")), ...(sortOrder === undefined ? {} : { sortOrder }) };
  });
  const projectWbs = objectIdAt(project, "WBSObjectId");
  const wbsOf = (item: Item, field: Field) => {
    const objectId = field.text as P6ObjectId | undefined;
    if (objectId === undefined || objectId === projectWbs) return [];
    return wbs.paths.get(objectId) ?? stop(item, field, notInThisFile(`its ${field.name}`, objectId));
  };

  const codesByObjectId = new Map(topThenProject("ActivityCodeType").map(readCode).map((code) => [code.objectId, code]));
  for (const code of codesByObjectId.values()) outsideTheRules.push(...code.outsideTheRules);
  const codeValues = new Map(
    topThenProject("ActivityCode").map((placed) => {
      const { element } = placed;
      const typeField = fieldOf(placed, "CodeTypeObjectId");
      const typeObjectId = objectIdAt(element, "CodeTypeObjectId");
      const code = typeObjectId === undefined ? undefined : codesByObjectId.get(typeObjectId);
      const item = codeValueItem(code?.names, { value: textAsWritten(element, "CodeValue"), objectId: objectIdAt(element, "ObjectId") });
      const objectId = neededObjectId(item, fieldOf(placed, "ObjectId"));
      if (typeObjectId === undefined) return stop(item, typeField, `it names no ${typeField.name}. ${EXPORT_AGAIN}`);
      if (code === undefined) return stop(item, typeField, notInThisFile(`its ${typeField.name}`, typeObjectId));
      const value = codeValueInput(placed, item, outsideTheRules);
      code.values.push(value);
      code.placedValues.push(placed);
      return [objectId, { code, value: value.value }] as const;
    }),
  );
  const codesInP6 = [...codesByObjectId.values()];
  const codes: CodeInput[] = codesInP6.map(({ input, values }) => ({ ...input, values }));
  const codeOf = (item: Item, assigned: PlacedAssignedCode) => {
    const typeField = fieldOf(assigned, "TypeObjectId");
    const valueField = fieldOf(assigned, "ValueObjectId");
    const typeObjectId = needed(item, typeField, `one of its activity codes names no ${typeField.name}`) as P6ObjectId;
    const valueObjectId = needed(item, valueField, "one of its activity codes names no value") as P6ObjectId;
    const code = codesByObjectId.get(typeObjectId) ?? stop(item, typeField, notInThisFile("one of its activity codes", typeObjectId));
    const value = codeValues.get(valueObjectId) ?? stop(item, valueField, notInThisFile(`its value for ${activityCodeName(code.names)}`, valueObjectId));
    if (value.code !== code) {
      stop(item, valueField, `it has value ${quoted(value.value)} under ${activityCodeName(code.names)}, but that value belongs to ${activityCodeName(value.code.names)}`);
    }
    return { type: code.input.name, value: value.value };
  };

  const placedActivities = listed("Project/Activity", [project], placedProject.place);
  const idByObjectId = new Map(
    placedActivities.map((activity) => {
      const item = itemOfActivity(activity);
      const objectId = neededObjectId(item, fieldOf(activity, "ObjectId"));
      return [objectId, needed(item, fieldOf(activity, "Id"))];
    }),
  );
  const relationships = listed("Project/Relationship", [project], placedProject.place);
  if (relationships.length > 0 && placedActivities.length === 0) throw new P6FileError(inTheFile("This P6 XML file has relationships but no activities. Export it from P6 again."));
  const unfilteredRelationships = childrenNamed(original, "Project").flatMap((unfiltered) => childrenNamed(unfiltered, "Relationship"));
  const found: Found = { diagnostics, outsideTheRules };
  const predecessors = new Map<P6ObjectId, ActivityInput["predecessors"]>();
  relationships.forEach((relationship, i) => {
    const endOf = (name: "PredecessorActivityObjectId" | "SuccessorActivityObjectId") => {
      const field = fieldOf(relationship, name);
      const objectId = field.text as P6ObjectId | undefined;
      return { field, objectId, id: objectId === undefined ? undefined : idByObjectId.get(objectId) };
    };
    const predecessor = endOf("PredecessorActivityObjectId");
    const successor = endOf("SuccessorActivityObjectId");
    const item = relationshipItem({ predecessor: predecessor.id, successor: successor.id });
    const activityAt = ({ field, objectId, id }: ReturnType<typeof endOf>) => {
      if (objectId === undefined) return stop(item, field, `it has no ${field.name}`);
      if (id !== undefined) return { objectId, id };
      const unfiltered = unfilteredRelationships[i];
      return stop(item, field, unfiltered && linksTwoProjects(unfiltered) ? `its ${field.name} is in another project` : notInThisFile(`its ${field.name}`, objectId));
    };
    const from = activityAt(predecessor);
    const to = activityAt(successor);
    const lag = neededMinutes(found, item, fieldOf(relationship, "Lag"), lagProblem);
    const typeField = fieldOf(relationship, "Type");
    const typeText = needed(item, typeField);
    const type = fromP6(RELATIONSHIP_TYPE, typeText, () => problemAt(item, typeField, `OpenCPM doesn't know the type ${quoted(typeText)}`));
    const list = predecessors.get(to.objectId) ?? [];
    list.push({ id: from.id, type, lag });
    predecessors.set(to.objectId, list);
  });
  const context: ActivityContext = {
    ...found,
    usesExpectedFinishes: usesExpectedFinishes(placedProject),
    nameOf,
    calendarIdOf,
    wbsOf,
    codeOf,
    predecessorsOf: (objectId) => predecessors.get(objectId) ?? [],
  };

  const read = placedActivities.map((activity) => readActivity(activity, context));
  if (diagnostics.length > 0) return { diagnostics: sortDiagnostics(diagnostics) };

  const finishBy = projectDate(projectPart, "MustFinishByDate");
  const input: ScheduleInput = {
    project: {
      name: projectName,
      id,
      start: neededProjectDate(projectPart, "PlannedStartDate"),
      dataDate: neededProjectDate(projectPart, "DataDate"),
      calendar: calendarIdOf(item, fieldOf(placedProject, "ActivityDefaultCalendarObjectId")),
      ...(finishBy ? { finishBy } : {}),
      options: optionsInput(projectPart),
      wbsSeparator: separator,
    },
    calendars: calendars.map(({ calendar, id }) => calendarInput(calendar, id, outsideTheRules)),
    codes,
    wbs: wbsInput,
    activities: read.map((activity) => activity.input),
  };

  if (outsideTheRules.length > 0) return { diagnostics: sortDiagnostics(outsideTheRules) };
  const { schedule, diagnostics: shapeDiagnostics } = readShape(input);
  if (!schedule) return { diagnostics: shapeDiagnostics };
  const problems = [...clashingCodes(schedule.codes, codesInP6), ...wbs.clashes];
  if (problems.length > 0) return { diagnostics: sortDiagnostics(problems) };
  const byActivityId = (a: { id: string }, b: { id: string }) => (a.id === b.id ? 0 : a.id < b.id ? -1 : 1);
  return {
    read: {
      schedule,
      shortenedNames,
      resourceCalendars: [...resourceCalendarNames.values()],
      activities: new Map(read.map((activity) => [activity.input.id, activity.record])),
      expectedFinishesLeftOut: read.flatMap(({ expectedFinishesLeftOut }) => expectedFinishesLeftOut).sort(byActivityId),
      constraintsLeftOut: read.flatMap(({ constraintsLeftOut }) => constraintsLeftOut).sort(byActivityId),
      notRead: notRead(original),
    },
    diagnostics: [],
  };
}

/** Imports one P6 project from P6 XML. Anything OpenCPM doesn't model is counted in `notRead`, never dropped silently; see `summarizeNotRead`. A project, WBS or activity name longer than P6 Professional holds is cut to its limit and listed in full in `shortenedNames`. An Expected Finish comes in on an activity or milestone that isn't complete, and on an activity in progress it takes the place of the remaining duration, unless the activity is As Late As Possible or the file turns "Use expected finish dates" off; one left out is listed in `expectedFinishesLeftOut`. A constraint on a level of effort, a secondary or mandatory one included, is left out and listed in `constraintsLeftOut`. Returns diagnostics, and no `read`, for a schedule OpenCPM can't hold, such as a mandatory constraint on any other activity, and for a Task Dependent or Resource Dependent activity with no planned duration, one in progress with no remaining duration or Expected Finish, or a relationship with no lag (C0801). Returns diagnostics too for an activity code dictionary OpenCPM refuses, such as two code types with one name (C0514), and for two WBS nodes side by side with one code (C0502). Returns C0802 for a file it can't import for any other reason: cut off, a tag that isn't closed or doesn't match, a number code for a character XML doesn't allow, not exactly one root element or one `<Project>`, a required element missing, a date or time not written as P6 writes one, a WBS Summary activity, the project or an activity on a Resource calendar, a code value whose code type isn't in the file, a code value under another value, an activity code whose value belongs to another code type, or a relationship to an activity that isn't in the file. Each message names the item as P6 does, and `where.path` is its place in the P6 file. Throws only when `xml` isn't text, or when OpenCPM has a bug. */
export function importP6Xml(xml: string): ImportResult {
  if (typeof xml !== "string") throw new TypeError(`importP6Xml needs P6 XML text, not ${describeValue(xml)}`);
  try {
    return importProject(xml);
  } catch (error) {
    if (!(error instanceof P6FileError)) throw error;
    return { diagnostics: [diagnosticOf("C0802", error.problem)] };
  }
}
