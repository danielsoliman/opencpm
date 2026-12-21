import { describeValue } from "@opencpm/lang";
import type { NotRead } from "./fields.ts";
import { RESOURCE_CALENDARS_ISSUE, type CpmIssue } from "./read.ts";

/** A named group of P6 XML elements the import doesn't bring in: what they are, their paths, and either the CPM issue that will bring them in or the reason they're never read. */
export type NotReadGroup = { what: string; elements: readonly string[] } & ({ issue: CpmIssue; reason?: never } | { reason: string; issue?: never });

const amounts = (prefix: string) =>
  ["Actual", "AtCompletion", "Planned", "Remaining"].flatMap((stage) =>
    ["LaborCost", "LaborUnits", "NonLaborCost", "NonLaborUnits"].map((kind) => `${prefix}${stage}${kind}`),
  );

export const NOT_READ_GROUPS: readonly NotReadGroup[] = [
  {
    reason: "never read: P6 recalculates or replaces them",
    what: "Dates and durations P6 calculates, and P6's internal IDs",
    elements: [
      "ActivityCode/CodeTypeObjectId",
      "Calendar/ProjectObjectId",
      "Project/Activity/ActualDuration",
      "Project/Activity/AtCompletionDuration",
      "Project/Activity/FinishDate",
      "Project/Activity/GUID",
      "Project/Activity/PlannedFinishDate",
      "Project/Activity/PlannedStartDate",
      "Project/Activity/ProjectObjectId",
      "Project/Activity/StartDate",
      "Project/ActivityCode/CodeTypeObjectId",
      "Project/ActivityCode/ProjectObjectId",
      "Project/ActivityCodeType/ProjectObjectId",
      "Project/AddedBy",
      "Project/Calendar/ProjectObjectId",
      "Project/CheckOutStatus",
      "Project/DateAdded",
      "Project/GUID",
      "Project/LastUpdateDate",
      "Project/ObjectId",
      "Project/ParentEPSObjectId",
      "Project/Relationship/ObjectId",
      "Project/Relationship/PredecessorProjectObjectId",
      "Project/Relationship/SuccessorProjectObjectId",
      "Project/ScheduleOptions/ProjectObjectId",
      "Project/ScheduledFinishDate",
      "Project/SummaryActualStartDate",
      "Project/SummaryPlannedDuration",
      "Project/SummaryRemainingDuration",
      "Project/SummaryStartDateVariance",
      "Project/WBS/ProjectObjectId",
      "Project/WBS/GUID",
      "ProjectList",
    ],
  },
  {
    issue: "CPM-49",
    what: "Costs and units",
    elements: [
      ...amounts("Project/Activity/"),
      ...["LaborCost", "LaborUnits", "NonLaborCost", "NonLaborUnits"].map((kind) => `Project/Activity/ActualThisPeriod${kind}`),
      "Currency",
      "DisplayCurrency",
      "FinancialPeriodTemplate",
      "Project/Activity/AtCompletionExpenseCost",
      "Project/Activity/EstimatedWeight",
      "Project/ActivityDefaultCostAccountObjectId",
      "Project/ActivityDefaultPricePerUnit",
      "Project/AllowNegativeActualUnitsFlag",
      "Project/AnnualDiscountRate",
      "Project/CostQuantityRecalculateFlag",
      "Project/DefaultPriceTimeUnits",
      "Project/DiscountApplicationPeriod",
      "Project/EarnedValueComputeType",
      "Project/EarnedValueETCComputeType",
      "Project/EarnedValueETCUserValue",
      "Project/EarnedValueUserPercent",
      "Project/FinancialPeriodTemplateId",
      "Project/FiscalYearStartMonth",
      "Project/IndependentETCLaborUnits",
      "Project/IndependentETCTotalCost",
      "Project/LastFinancialPeriodObjectId",
      "Project/LinkActualToActualThisPeriod",
      "Project/OriginalBudget",
      "Project/UseProjectBaselineForEarnedValue",
      "Project/WBS/OriginalBudget",
    ],
  },
  {
    issue: "CPM-50",
    what: "Resources and resource assignments",
    elements: [
      "Project/Activity/AutoComputeActuals",
      "Project/Activity/Feedback",
      "Project/Activity/IsNewFeedback",
      "Project/Activity/NotesToResources",
      "Project/Activity/PrimaryResourceObjectId",
      "Project/Activity/ReviewRequired",
      "Project/AllowStatusReview",
      "Project/PrimaryResourcesCanMarkActivitiesAsCompleted",
      "Project/ResourcesCanAssignThemselvesToActivities",
      "Project/Activity/LevelingPriority",
      "Project/AssignmentDefaultDrivingFlag",
      "Project/AssignmentDefaultRateType",
      "Project/LevelingPriority",
      "Project/ResourceAssignment",
      "Project/ResourceCanBeAssignedToSameActivityMoreThanOnce",
      "Resource",
      "ResourceRate",
    ],
  },
  {
    issue: "CPM-51",
    what: "User-defined fields",
    elements: ["Project/Activity/UDF", "Project/UDF", "UDFType"],
  },
  {
    issue: "CPM-52",
    what: "Percent complete and duration types",
    elements: [
      "Project/Activity/DurationPercentComplete",
      "Project/Activity/DurationType",
      "Project/Activity/NonLaborUnitsPercentComplete",
      "Project/Activity/PercentComplete",
      "Project/Activity/PercentCompleteType",
      "Project/Activity/PhysicalPercentComplete",
      "Project/Activity/ScopePercentComplete",
      "Project/Activity/UnitsPercentComplete",
      "Project/ActivityDefaultDurationType",
      "Project/ActivityDefaultPercentCompleteType",
      "Project/ActivityPercentCompleteBasedOnActivitySteps",
      "Project/AddActualToRemaining",
      "Project/LinkPercentCompleteWithActual",
      "Project/LinkPlannedAndAtCompletionFlag",
      "Project/ResetPlannedToRemainingFlag",
    ],
  },
  {
    issue: "CPM-53",
    what: "Activity code and WBS details: descriptions, order and scope",
    elements: [
      "ActivityCode/Description",
      "ActivityCode/SequenceNumber",
      "ActivityCodeType/IsSecureCode",
      "ActivityCodeType/Length",
      "ActivityCodeType/Scope",
      "ActivityCodeType/SequenceNumber",
      "Project/ActivityCode/Description",
      "Project/ActivityCode/SequenceNumber",
      "Project/ActivityCodeType/IsSecureCode",
      "Project/ActivityCodeType/Length",
      "Project/ActivityCodeType/Scope",
      "Project/ActivityCodeType/SequenceNumber",
    ],
  },
  {
    issue: "CPM-55",
    what: "Project settings OpenCPM doesn't model",
    elements: [
      "Project/Activity/IsStarred",
      "Project/ActivityDefaultActivityType",
      "Project/ActivityDefaultCalendarName",
      "Project/ActivityIdIncrement",
      "Project/ActivityIdBasedOnSelectedActivity",
      "Project/ActivityIdPrefix",
      "Project/ActivityIdSuffix",
      "Project/AnticipatedFinishDate",
      "Project/AnticipatedStartDate",
      "Project/CalculateFloatBasedOnFinishDate",
      "Project/CriticalActivityFloatThreshold",
      "Project/CriticalFloatThreshold",
      "Project/EnableSummarization",
      "Project/IgnoreOtherProjectRelationships",
      "Project/MaximumMultipleFloatPaths",
      "Project/MultipleFloatPathsEnabled",
      "Project/MultipleFloatPathsEndingActivityObjectId",
      "Project/MultipleFloatPathsUseTotalFloat",
      "Project/ProjectForecastStartDate",
      "Project/Status",
      "Project/StrategicPriority",
      "Project/SummarizeToWBSLevel",
      "Project/SummaryLevel",
      "Project/WebSiteRootDirectory",
      "Project/WebSiteURL",
      ...[
        "CalculateFloatBasedOnFinishDate",
        "CriticalActivityFloatThreshold",
        "ExternalProjectPriorityLimit",
        "IgnoreOtherProjectRelationships",
        "IncludeExternalResAss",
        "LevelAllResources",
        "LevelWithinFloat",
        "MaximumMultipleFloatPaths",
        "MinFloatToPreserve",
        "MultipleFloatPathsEnabled",
        "MultipleFloatPathsEndingActivityObjectId",
        "MultipleFloatPathsUseTotalFloat",
        "OverAllocationPercentage",
        "PreserveScheduledEarlyAndLateDates",
        "PriorityList",
        "ResourceList",
      ].map((field) => `Project/ScheduleOptions/${field}`),
    ],
  },
  {
    issue: "CPM-72",
    what: "Global calendars shared across projects",
    elements: ["Calendar/IsDefault", "Project/Calendar/IsDefault"],
  },
  {
    issue: "CPM-64",
    what: "WBS and project details: status, OBS, earned value settings, anticipated dates and category",
    elements: [
      "OBS",
      "Project/OBSObjectId",
      ...[
        "AnticipatedFinishDate",
        "AnticipatedStartDate",
        "EarnedValueComputeType",
        "EarnedValueETCComputeType",
        "EarnedValueETCUserValue",
        "EarnedValueUserPercent",
        "IndependentETCLaborUnits",
        "IndependentETCTotalCost",
        "OBSObjectId",
        "Status",
        "WBSCategoryObjectId",
      ].map((field) => `Project/WBS/${field}`),
    ],
  },
  {
    issue: "CPM-66",
    what: "External dates from relationships to other projects",
    elements: ["Project/Activity/ExternalEarlyStartDate", "Project/Activity/ExternalLateFinishDate"],
  },
  {
    issue: RESOURCE_CALENDARS_ISSUE,
    what: "Calendar details: hours per week, month and year, the personal flag, the parent calendar",
    elements: ["Calendar/", "Project/Calendar/"].flatMap((prefix) =>
      ["BaseCalendarObjectId", "HoursPerMonth", "HoursPerWeek", "HoursPerYear", "IsPersonal"].map((field) => `${prefix}${field}`),
    ),
  },
  {
    issue: "CPM-130",
    what: "Baselines",
    elements: ["BaselineProject", "Project/CurrentBaselineProjectObjectId"],
  },
  {
    issue: "CPM-132",
    what: "Relationship comments",
    elements: ["Project/Relationship/Comments"],
  },
];

/** `NotRead`, grouped: each group with fields left out, and the paths no group names yet. */
export type NotReadSummary = {
  groups: { group: NotReadGroup; fields: number }[];
  unnamed: { path: string; fields: number }[];
};

/** Groups an import's `notRead` counts by what they are and why they weren't brought in, for a report a scheduler can read. Groups with nothing left out are dropped. Throws when `report` isn't such counts. */
export function summarizeNotRead(report: NotRead): NotReadSummary {
  const needs = "summarizeNotRead needs the notRead counts importP6Xml returns";
  if (Object.prototype.toString.call(report) !== "[object Object]") throw new TypeError(`${needs}, not ${describeValue(report)}`);
  const bad = Object.entries(report).find(([, count]) => !Number.isInteger(count) || count < 0);
  if (bad) throw new TypeError(`${needs}, not ${describeValue(bad[1])} for ${bad[0]}`);
  const fieldsIn = (paths: readonly string[]) => paths.reduce((sum, path) => sum + (report[path] ?? 0), 0);
  const named = new Set(NOT_READ_GROUPS.flatMap((group) => group.elements));
  return {
    groups: NOT_READ_GROUPS.map((group) => ({ group, fields: fieldsIn(group.elements) })).filter(({ fields }) => fields > 0),
    unnamed: Object.keys(report)
      .filter((path) => !named.has(path))
      .sort()
      .map((path) => ({ path, fields: report[path] ?? 0 })),
  };
}
