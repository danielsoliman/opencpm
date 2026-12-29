import type { LimitationCode } from "../schema/codes.ts";
import type { Activity } from "../schema/schedule.ts";

export type ActivityLimitation = Extract<LimitationCode, "C0911">;

export const showsLateDatesOnly = ({ constraint, progress }: Activity): boolean => constraint?.kind === "as-late-as-possible" && progress.status !== "complete";

export const activityLimitations = (activity: Activity): ActivityLimitation[] => (showsLateDatesOnly(activity) ? ["C0911"] : []);
