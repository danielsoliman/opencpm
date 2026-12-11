# How a feature moves from idea to merged

Adapted from Loft's `work/README.md`. One difference runs through all of it: **OpenCPM's documents live in Linear, and stay there.** Loft drafts in Linear and copies the approved file into the repo; OpenCPM never does. The approved Linear document is the record.

| Stage | Skill | Artifact | What it settles |
|---|---|---|---|
| Intent | `/intent` | Linear document `Intent: <title>` | What is wanted, why, and how we'd know it's done, in the owner's words |
| Spec | `/spec` | Linear document `Spec: <title>` | The design: alternatives weighed, scope locked, what exists, what not to touch |
| Plan | `/plan` | Linear document `Plan: <title>` | The build strategy: files, PR cut, sequence, proof per step |
| Build | `/build` | commits on a branch | The code, step by step, each step proven before the next |
| Ship | `/closeout` | the PR | Gates: rebase, tests, diff matches plan, closeout |

## Routes

- **Feature or language change** → the full pipeline.
- **Bug** → `/investigate` (root cause, regression test), then `/closeout`.
- **Chore** (docs, tooling, regenerating a generated file) → `/closeout` directly.

`/intent` makes this call first and says which route it picked.

## The feature's issue and its documents

Every feature has one issue in the Linear team **OpenCPM** (key `CPM`), labeled `Feature`. Its intent, spec and plan are Linear documents attached to that issue (`save_document` with `issue: CPM-<n>`), so they show on the card. Every feature also has a **slug**: short kebab-case, used for the branch (`feat/<slug>`) and the scratch folder (`.scratch/<slug>/`).

A feature built in phases keeps one intent; each later phase has its own issue and its own `Spec <n>: <title>` and `Plan <n>: <title>` documents. A later phase starts at `/spec`.

## Document layout

- **Title:** `<Stage>: <title>`, as the document's own title, not a line in it.
- **First line:** `Status: draft · Feature: CPM-<n> · Slug: <slug>`. On approval the status becomes `approved <date>`.
- **Banner, second line:** while a draft, `Draft: comment or edit here.` On approval, `Approved <date>. Read-only: changes go through a new revision of this stage.`
- Then the stage's sections.
- Every code-style name goes in a Markdown code span: Linear reads a bare `__name__` as bold and a bare `<Name>` as a tag.

## Review

The owner comments or edits in the document. A comment does not reach the session on its own: when the owner says "apply my comments", read the document's threads (`list_comments` with `documentId`; a comment on a highlighted passage carries it as `quotedText`), apply each in the document with a `patch` edit, and reply in its thread with `linear-agent comment <document-id> --reply-to <comment-id>` (body on stdin), so the reply shows as the agent, not as the owner. A machine without `linear-agent` replies with the connector's `save_comment` and says so. The owner resolves a thread once satisfied.

For an outside review (Neon, the council), read the document and write it to `.scratch/<slug>/<stage>.md`; reviewers read files. Never commit it.

## Approval

A stage is approved only by the literal phrase **`approve intent <slug>`**, **`approve spec <slug>`** or **`approve plan <slug>`**. "Looks good" is feedback. On the phrase:

1. Check for open threads (`list_comments` with `documentId`). Any thread without `resolvedAt` stops the approval: name each by its `quotedText` or first line, and ask the owner to resolve or answer it.
2. Update the first line and the banner as "Document layout" says.
3. Move the feature's issue to the next column ("Tracking" below).

Nothing is committed for an approval. An approved document is not edited again, except a plan's checklist and **Departures** during the build. A design change after approval is a new revision of that stage: a new document titled `<Stage> r2: <title>`, approved the same way, and the old one's banner points to it.

## When source edits may start

A feature's code starts once its plan document is approved. A fix or a chore starts when the owner says go. The branch name says the route: `feat/`, `fix/`, `chore/`.

## Tracking

Linear holds status and the documents; git holds code. An issue never carries a design argument in its description: that goes in the documents.

- **Labels are routes:** `Feature`, `Bug`, `Chore`. One per issue.
- **Columns are stages:**

  | Column | A feature is here when… | Moved by |
  |---|---|---|
  | Backlog | parked; no intent yet | — |
  | Todo | ready to start (bugs and chores start here) | the owner |
  | Intent | the intent is being drafted | `/intent`, when it opens the issue |
  | Spec | the intent is approved | `/intent`, on `approve intent` |
  | Plan | the spec is approved | `/spec`, on `approve spec` |
  | Build | the plan is approved (a bug: investigation started) | `/plan`, on `approve plan`; `/investigate` |
  | In Review | a PR is open | Linear, from the PR's link line |
  | Done | merged | Linear, when the PR carrying `Fixes` merges |

- **One issue per feature, one sub-issue per PR.** On `approve plan`, `/plan` creates a sub-issue for each PR in the plan's **PR decomposition** and writes its key on that checklist line.
- **PRs link by their description.** `Fixes CPM-<n>` for the PR's own sub-issue (or the bug or chore), `Part of CPM-<m>` for the feature. The last PR of the decomposition says `Fixes` for the feature too.
- **Order between issues is a relation, never prose.** "Waits on CPM-12" is set as CPM-12 *blocks* this issue.
- **The parking lot is the Backlog.** An idea or a "while I'm in here" change found mid-work becomes a Backlog issue, never a note in a file.
- **Linear never blocks the pipeline.** A session without the Linear connector says so, drafts in `.scratch/<slug>/<stage>.md`, and tells the owner what to move by hand.

## Departures

A plan is a promise about which files change and in what order. When the build has to break it, the departure is recorded in the plan document's **Departures** section *before* the commit that departs, and that commit's message ends with `Departure: <n>`. `/closeout` checks that every file outside the plan's **Files affected** is named by a departure.

## Lessons become tests

At closeout, each departure becomes a lesson. A lesson that would have saved the build becomes a test, or a CPM issue to write one (CLAUDE.md, "Rules live in tests").
