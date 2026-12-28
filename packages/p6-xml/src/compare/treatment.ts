import {
  activityLimitations,
  momentFrom,
  type Activity,
  type ActivityLimitation,
  type Calculated,
  type Dates,
  type Diagnostic,
  type LimitationCode,
  type LocalDateTime,
} from "@opencpm/lang";
import { LIMITATION_ISSUES, type CpmIssue, type RecordedLimitation, type StoredDates, type StoredDurations } from "../read.ts";

export type Hold = "held" | "held-with-unknown-duration" | "held-unless-duration-changed";

export type CodeTreatments = Record<ActivityLimitation, "no-dates" | Hold> & Record<Exclude<LimitationCode, ActivityLimitation>, "no-effect-on-dates" | "stops-everything">;
export type ImportTreatments = Record<RecordedLimitation, Hold>;

const CODE_TREATMENTS = {
  C0910: "no-dates",
  C0911: "held",
  C0913: "no-effect-on-dates",
  C0915: "stops-everything",
  C0916: "stops-everything",
} as const satisfies CodeTreatments;

const IMPORT_TREATMENTS = {
  "resource-dependent": "held-with-unknown-duration",
  "expected-finish": "held-unless-duration-changed",
  "suspend-resume": "held-with-unknown-duration",
} as const satisfies ImportTreatments;

const IMPORT_LIMITATIONS = Object.keys(IMPORT_TREATMENTS) as RecordedLimitation[];

export const isRecordedLimitation = (value: unknown): value is RecordedLimitation => IMPORT_LIMITATIONS.some((limitation) => limitation === value);

/** Why an activity's dates weren't compared, by `kind`: it's `complete`, P6 stored no dates for it or only some (`no-p6-dates`), OpenCPM doesn't calculate it yet (`not-calculated`, with the `code` that says why), or the import left out something its dates depend on (`import-limitation`). */
export type NotComparedReason =
  | { kind: "complete" }
  | { kind: "no-p6-dates" }
  | { kind: "not-calculated"; code: Diagnostic["code"] }
  | { kind: "import-limitation"; limitation: RecordedLimitation; issue: CpmIssue };

export type P6Record = { limitations: readonly RecordedLimitation[]; stored: StoredDates; durations: StoredDurations };
export type P6Dates = { early: Dates; late: Dates };

export type Treatment =
  | { kind: "complete" }
  | { kind: "left-out"; reason: NotComparedReason }
  | { kind: "no-dates"; reason: NotComparedReason }
  | { kind: "held"; reason: NotComparedReason; dates: P6Dates; holds: readonly Hold[] }
  | { kind: "compared"; dates: P6Dates };

function pairOf(start: LocalDateTime | undefined, finish: LocalDateTime | undefined): Dates | undefined {
  if (start === undefined || finish === undefined || finish < start) return undefined;
  return { start: momentFrom(start), finish: momentFrom(finish) };
}

function p6DatesOf(activity: Activity, { earlyStart, earlyFinish, lateStart, lateFinish }: StoredDates): P6Dates | undefined {
  const oneDateIsEnough = activity.kind === "milestone";
  const early = oneDateIsEnough ? pairOf(earlyStart ?? earlyFinish, earlyFinish ?? earlyStart) : pairOf(earlyStart, earlyFinish);
  const late = oneDateIsEnough ? pairOf(lateStart ?? lateFinish, lateFinish ?? lateStart) : pairOf(lateStart, lateFinish);
  return early && late && { early, late };
}

export const carriesExpectedFinish = ({ progress }: Activity) => "expectedFinish" in progress && progress.expectedFinish !== undefined;

export function treatmentOf(activity: Activity, { limitations, stored }: P6Record): Treatment {
  if (activity.progress.status === "complete") return { kind: "complete" };
  const recorded: readonly RecordedLimitation[] = carriesExpectedFinish(activity) ? [...limitations, "expected-finish"] : limitations;
  const causes: { treatment: "no-dates" | Hold; reason: NotComparedReason }[] = [
    ...activityLimitations(activity).map((code) => ({ treatment: CODE_TREATMENTS[code], reason: { kind: "not-calculated" as const, code } })),
    ...IMPORT_LIMITATIONS.filter((limitation) => recorded.includes(limitation)).map((limitation) => ({
      treatment: IMPORT_TREATMENTS[limitation],
      reason: { kind: "import-limitation" as const, limitation, issue: LIMITATION_ISSUES[limitation] },
    })),
  ];
  const withoutDates = causes.find(({ treatment }) => treatment === "no-dates");
  if (withoutDates) return { kind: "no-dates", reason: withoutDates.reason };
  const [cause] = causes;
  const dates = p6DatesOf(activity, stored);
  if (!dates) return { kind: "left-out", reason: cause?.reason ?? { kind: "no-p6-dates" } };
  if (!cause) return { kind: "compared", dates };
  return { kind: "held", reason: cause.reason, dates, holds: causes.flatMap(({ treatment }) => (treatment === "no-dates" ? [] : [treatment])) };
}

const stopsEverything = (diagnostic: Diagnostic) =>
  diagnostic.severity === undefined || (diagnostic.severity === "limitation" && CODE_TREATMENTS[diagnostic.code] === "stops-everything");

export const stopCode = ({ calculated, diagnostics }: Calculated): Diagnostic["code"] | undefined => (calculated ? undefined : diagnostics.find(stopsEverything)?.code);
