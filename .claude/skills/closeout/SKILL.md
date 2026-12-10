---
name: closeout
description: Ship workflow: rebase onto main, run the tests, check the diff against the plan, walk the owner through it, open the PR, record the closeout. Use when the user says "ship it", "/closeout", "let's merge this", or work on a feature, fix or chore is done and ready to go out.
---

# /closeout — the closeout inspection

Nothing merges without passing every gate, in order. A failed gate stops the line. Read `PIPELINE.md` for the pipeline this closes.

Learn the mode from the branch name: `feat/<slug>` with an approved `Plan:` document means a planned feature (Gates 3a and 4 apply); `fix/…` a fix and `chore/…` a chore (Gate 3b instead). Anything else: ask the owner.

## Gate 1 — Rebase onto main

`git fetch origin && git rebase origin/main`. Rebase, not merge. If a conflict resolution involves a judgment call, explain it in plain language first. Push with `--force-with-lease` afterwards on your own unmerged branch, never on `main`.

## Gate 2 — Tests

`pnpm test`. **All green or we stop.** A failing test is never skipped, deleted or marked expected-to-fail; switch to `/investigate`. New code in this diff with no test gets one now.

## Gate 3 — Diff review (owner gate)

Review the entire diff, then walk the owner through it in plain language: every file touched, what changed and why. He approves work he can't re-inspect later, so the explanation is the inspection.

### 3a — Planned feature: the diff matches the plan

- `git diff --name-only origin/main...HEAD` against the plan's **Files affected** and **Generated files to regenerate**. Flag every extra file by name. `CLAUDE.md`, `PIPELINE.md` and `skills/` are paperwork, never extras.
- Each flagged file must be named by an entry in the plan's **Departures**, and its commit must end with `Departure: <n>`. One that isn't is an *undocumented* departure: stop; the owner decides whether it's recorded now or reverted.
- Golden diffs: show them and explain each in one line. A golden that changed for a reason nobody can state is a regression until proven otherwise.

### 3b — Fix or chore

- **Fix:** the regression test from `/investigate` is in the diff, in a commit *before* the fix commit (the proof it was red first), and green now. No test, no ship.
- **Chore:** nothing under `packages/` changed beyond generated output; anything else means it wasn't a chore. Stop and say so.

### Neon loop, both modes

Run the `neon-loop` skill on the PR diff (base `origin/main`, the changed paths only) before the walk-through, so the owner inspects a reviewed diff and sees what Neon found, what was fixed and what was declined. A fix from the loop is a commit; Gate 2 runs again after it. `neon-loop` is an owner-level skill; a session without it says so and skips the loop. Skip it too, and say so, when the diff carries no code.

### Sweep, both modes

- Debug leftovers: `console.log`, commented-out code, test stubs
- Secrets or keys in the diff
- Hand-edited generated files
- Files changed that the owner wasn't told about

Wait for explicit approval before Gate 4.

## Gate 4 — Record (planned features)

- Check this PR off in the plan document's **PR decomposition** (a `patch` edit). Don't move the feature's issue here; the PR's `Fixes` line closes it on merge.
- Turn each **Departure** into one **Lessons** line in the plan document: what the plan got wrong and why. A lesson that would have saved the build becomes a test in this PR, or a BAT issue to write one. Never a CLAUDE.md line on its own.
- File a Backlog issue for anything this PR found and deferred.

## Gate 5 — Push, PR

- Push with `--force-with-lease` if Gate 1 rewrote history; plain push otherwise.
- Open the PR. Body: the Linear link lines first (`PIPELINE.md`, "Tracking"): `Fixes BAT-<n>` for this PR's own issue, and for a feature `Part of BAT-<m>`, or `Fixes BAT-<m>` when this is the decomposition's last PR. Then the Gate 3 walkthrough, the test output, departures and what was deferred, and the neon-loop line. End with the `🤖 Generated with Claude Code` line and the link to the session that produced the work, on its own line beneath it. If the session link is unavailable, say so in the body.

## Hard rules

- Never commit build work directly to `main`.
- Never force-push `main`.
- Never ship with a red test, a skipped gate, an undocumented departure or unexplained diff content.
- If anything feels off at any gate, stop and say so.
