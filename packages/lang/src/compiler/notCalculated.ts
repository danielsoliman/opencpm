import type { LimitationCode } from "../schema/codes.ts";
import type { Activity } from "../schema/schedule.ts";

export type ActivityLimitation = Extract<LimitationCode, "C0910" | "C0911">;

export const showsLateDatesOnly = ({ constraint, progress }: Activity): boolean => constraint?.kind === "as-late-as-possible" && progress.status !== "complete";

export function activityLimitations(activity: Activity): ActivityLimitation[] {
  if (activity.progress.status === "complete") return [];
  const found: ActivityLimitation[] = [];
  if (activity.kind === "level-of-effort") found.push("C0910");
  if (showsLateDatesOnly(activity)) found.push("C0911");
  return found;
}
