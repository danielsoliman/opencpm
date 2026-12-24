import { writeFileSync } from "node:fs";
import { join } from "node:path";

const repository = { full_name: "owner/opencpm" };
const pullRequestFrom = (full_name) => ({ GITHUB_EVENT_NAME: "pull_request", event: { repository, pull_request: { head: { repo: { full_name } } } } });

export const FORK = pullRequestFrom("contributor/opencpm");
export const NOT_FORKS = {
  "the owner's own pull request": pullRequestFrom(repository.full_name),
  "a push to main": { GITHUB_EVENT_NAME: "push", event: { repository, ref: "refs/heads/main" } },
  "publishing a tag": { GITHUB_EVENT_NAME: "push", event: { repository, ref: "refs/tags/v0.4.0" } },
};

export function eventEnv({ GITHUB_EVENT_NAME, event }, folder) {
  const GITHUB_EVENT_PATH = join(folder, "event.json");
  writeFileSync(GITHUB_EVENT_PATH, JSON.stringify(event));
  return { GITHUB_EVENT_NAME, GITHUB_EVENT_PATH };
}
