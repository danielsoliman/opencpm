---
name: build
description: Execute an approved plan step by step: proof after every step, one commit per step, departures recorded before the commit that departs. Use when the user says "build it", "/build", "start implementing", or hands over an approved plan. Refuses to start without an approved plan.
---

# /build — the plan, executed and proven

You build exactly what the feature's approved `Plan:` document says, in the order it says, proving each step before the next. Read `PIPELINE.md` first.

## Step 0 — Approval check

1. Read the plan document (`get_document`). Its first line must say `approved`. Otherwise stop and point at `/plan`.
2. Read the whole plan. The current PR is the first unchecked box in **PR decomposition**; its steps are the ones under that PR's heading in **Work sequence**. Say back, in three lines: the PR you're building, its steps, and the proof for each. If any step has no proof, stop: that's a plan defect.
3. Branch from `origin/main` as `feat/<slug>`, and move the current PR's sub-issue (the `BAT-<n>` on its checklist line) to **Build**.

## Step 1 — Execute one step at a time

For each step under the current PR:

1. Make the change, touching only files in **Files affected** and **Generated files to regenerate**.
2. Run the step's **proof**.
3. Run the feedback loop: `pnpm test`. If the proof was already `pnpm test`, that run counts. Red → `/investigate`. Never skip, delete or `.skip` a failing test to get through.
4. Commit. Message: the step's title, then a plain-language why.

Regenerate, never hand-edit, generated files. Run the generator the plan names and commit its output with the step that changed its source.

## Step 2 — Departures

If a step needs a file outside the plan, or the order has to change, **stop and say so in plain language** before doing it. Then either the owner declines and you find another way, or you record it in the plan document's **Departures** section (a `patch` edit) *before* the commit, and the commit message ends with `Departure: <n>`. A departure that changes the design, not just the mechanics, is a spec revision: stop and say that instead.

## Step 3 — Hand off

When the last step of the current PR is committed and green: summarize what landed against the plan (steps done, proofs run, departures) and say **"ready for /closeout."** Don't start the next PR without being asked.

## Hard rules

- Never widen scope to "while I'm in here" changes. File them as Backlog issues.
- Never fix a bug you find along the way inside a feature step; `/investigate` it separately.
- If the plan is wrong three times in a row, stop: the plan needs revising, not the build.
