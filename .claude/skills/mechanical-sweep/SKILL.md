---
name: mechanical-sweep
description: Farm one already-decided edit across many files to subagents: scope fenced, meaning proven against a baseline, every judgment call reported back. An execution technique INSIDE a /build step or a /closeout chore, never a route of its own. Use when a settled rule forces the same edit across the fixtures, the tests, the docs or the comments.
---

# /mechanical-sweep — the same edit, many files, nothing lost

A sweep is a change where **the rule is already decided and only the application is left**: a re-spelling forced by a grammar change, a renamed export, a retired diagnostic code. The work is large, boring and parallel, which is exactly when it goes wrong quietly. A sweep fails by **scope sprawl**, by **a meaning quietly changed to make a test pass**, and by **a real bug papered over because the agent was told to get to green**.

## This is not a route

`/mechanical-sweep` authorizes nothing. It runs inside a route that already authorized the work:

- **Inside a `/build` step:** the plan named these files and is approved, and the sweep is that step's labor. The step's proof and the departure rule still bind.
- **Inside a `/closeout` chore:** docs, comments, tooling, regenerated output, nothing under `packages/` beyond generated files.
- **Never on its own.**

If the route is unclear, settle it before dispatching anyone.

## Two roles

- **The lead** is you. You own the inventory, the baseline, the brief, the generated outputs, the departures and the commit.
- **A worker** is a subagent, `sonnet` by default (the model ladder in `~/.claude/loft-preferences.md`). It edits only the files its brief allows, runs only the proof its brief names, and reports. A worker never regenerates anything, never touches implementation code, never commits.

## 1 — Before anyone is dispatched

- **Confirm the route.** For a build step: the plan is approved and this step's files are the plan's.
- **Prove it is mechanical.** The rule states in one paragraph with before and after for every shape, *including the shapes that must not change*. If the answer needs "it depends on the file", it isn't a sweep.
- **Take the baseline first.** Before any edit, capture an **independent oracle** of what the code *means* now: for OpenCPM, every fixture's parsed `Schedule` and compiled JSON. A re-spelling must move no date, and only a before-picture can prove that.
  - The oracle must not be written by the code under test alone. Pair it with positive probes for every shape the rule transforms and negative probes for every shape it leaves alone.
  - Prove the oracle bites: perturb one value, watch it fail, restore it.
  - **The baseline is the sweep's own first commit,** landed before any edit.
- **Build the inventory by search, not memory.** Grep for every reader: `src/`, tests, barrels, comment text, generated files, and composed forms a literal grep misses. The inventory is the allow list.

## 2 — Cut the work

- **Partition by file, never by concern.** Two workers in one file is not allowed.
- **Claude subagents may share this worktree only while their file sets are disjoint.** Neon reads only and is never a sweep worker.
- **Lead-owned files are excluded from every set, by name:** generated outputs, snapshots, fixtures, goldens.
- **Size sets so one death is cheap.** Recovery is free when sets are small and the report is per file.

## 3 — The brief

Seven parts, in this order.

1. **The worktree, absolutely,** plus: work only there, never run a git command that changes state, the lead commits. Name the other workers and their files. Scratch goes in `.scratch/` at the worktree root, never anywhere else.
2. **The allow list and the do-not-touch list, both by path.**
3. **The rule, with before and after for every shape,** including the shapes that must not change.
4. **Keep the meaning.** Verbatim:

   > Re-spell to keep each test's meaning. A probe of a rule that no longer exists is rewritten to probe the rule that replaced it, and every such change is listed in your report as `file:line`, old → new, and one line of why. Never widen an assertion to make it pass. If a rule has **no** replacement in the mapping below, stop and report that file. Deleting coverage is the owner's call, never yours.

   The brief carries the **mapping** that sentence refers to: old rule → replacement, one row each.
5. **Stop at a real difference.** Verbatim:

   > If something cannot be made green by the rule alone (a behaviour difference, a message that changed for another reason, a guard that no longer fires), leave it failing, capture the exact input and the failing command, and report it. Do **not** edit implementation code to make it green; a bug found mid-sweep is `/investigate`'s, not yours.

6. **The proof, as a command,** plus the baseline comparison from §1. Per file is best.
7. **The report shape.** Per file: green or not. Then every expected-value change that was not a pure application of the rule. Then everything left failing, with its exact difference.

## 4 — While it runs

- **Don't touch the files a worker owns.**
- **A resume is a new list, not a retry.** When a worker dies, re-run the proof yourself and hand back the files still red. Say that its saved edits stand.

## 5 — Landing it

- **Read every expected-value change the reports list.** That list is the sweep's real output.
- **Regenerate, as the lead, only the generators the brief names,** in dependency order. Run them a second time and confirm no diff.
- **Run `pnpm test`** and the baseline comparison.
- **Check tracked and untracked state:** `git status --short --untracked-files=all`.
- **A file outside the allow list stops the sweep,** before the change. Inside `/build`: the owner's direction, or a recorded departure. Inside a chore: the file is debris to remove, or the work was never a chore.
- **Only the lead commits,** after reading every report.

## Hard rules

- A sweep authorizes nothing: it runs inside `/build` or a `/closeout` chore.
- A worker never regenerates a generated file, updates a snapshot or touches a golden.
- A worker never edits implementation code to make a failure go away.
- A failing test is never deleted, skipped or loosened to finish a sweep.
- Every report is read before its diff is committed.
