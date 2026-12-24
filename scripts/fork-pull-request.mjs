import { readFileSync } from "node:fs";

export function isForkPullRequest({ GITHUB_EVENT_NAME, GITHUB_EVENT_PATH }) {
  if (GITHUB_EVENT_NAME !== "pull_request") return false;
  const { pull_request, repository } = JSON.parse(readFileSync(GITHUB_EVENT_PATH, "utf8"));
  return pull_request.head.repo.full_name !== repository.full_name;
}
