import type { Activity } from "./schedule.ts";
import type { LocalDateTime } from "./time.ts";
import type { DurationMinutes } from "./workTime.ts";

export type Actuals =
  | { status: "not-started" }
  | { status: "in-progress"; start: LocalDateTime; remaining: DurationMinutes | undefined }
  | { status: "complete"; start: LocalDateTime; finish: LocalDateTime };

export const expectedFinishOf = ({ progress }: Activity): LocalDateTime | undefined => ("expectedFinish" in progress ? progress.expectedFinish : undefined);

type ProgressOf<Kind extends Activity["kind"]> = Extract<Activity, { kind: Kind }>["progress"];

function activityActuals(progress: ProgressOf<"activity">): Actuals {
  switch (progress.status) {
    case "not-started":
      return { status: "not-started" };
    case "in-progress":
      return { status: "in-progress", start: progress.actualStart, remaining: progress.remaining };
    case "complete":
      return { status: "complete", start: progress.actualStart, finish: progress.actualFinish };
  }
}

function milestoneActuals(progress: ProgressOf<"milestone">): Actuals {
  switch (progress.status) {
    case "not-started":
      return { status: "not-started" };
    case "complete":
      return { status: "complete", start: progress.at, finish: progress.at };
  }
}

function levelOfEffortActuals(progress: ProgressOf<"level-of-effort">): Actuals {
  switch (progress.status) {
    case "not-started":
      return { status: "not-started" };
    case "in-progress":
      return { status: "in-progress", start: progress.actualStart, remaining: undefined };
    case "complete":
      return { status: "complete", start: progress.actualStart, finish: progress.actualFinish };
  }
}

export function actualsOf(activity: Activity): Actuals {
  switch (activity.kind) {
    case "activity":
      return activityActuals(activity.progress);
    case "milestone":
      return milestoneActuals(activity.progress);
    case "level-of-effort":
      return levelOfEffortActuals(activity.progress);
  }
}
