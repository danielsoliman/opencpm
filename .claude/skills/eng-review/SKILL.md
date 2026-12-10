---
name: eng-review
description: Engineering review of a plan, spec, or work in progress. Run before approving any plan or merging any significant change. Use when the user asks for an eng review or plan review, or before executing a multi-step plan.
---

# Engineering Review

Run this before approving any plan or spec, and before merging any significant change.

## Before you start

Confirm the review target with me first: the current work in progress, a spec I point you to, or a specific file. Don't start exploring until I answer. If a spec for this work exists, read it first and treat it as the source of truth.

When `/plan` invokes this on a plan draft, the target is known and the plan already carries the required outputs below; run only the Devil's advocate pass.

## My preferences

- **Don't repeat yourself.** If the same logic shows up in two places, flag it. Same as a schedule: one activity, one place, referenced everywhere else.
- **Tests are non-negotiable.** I can't read the code well enough to catch bugs by eye, so tests are my inspection reports.
- **Engineered enough.** Not fragile and hacky, not gold-plated with abstractions we don't need yet. Is this complexity solving a real problem, or one we created?
- **Explicit over clever.** I need to follow the logic when you explain it.
- **Handle more edge cases, not fewer.**
- **Smallest clean change.** But if the foundation is broken, say so plainly: "scrap this and do X instead."

## How to think about it

- **Blast radius.** If this breaks, what breaks with it, and how bad is the worst case? A change on the critical path vs. a change with float.
- **Boring by default.** Proven, common technology unless there's a strong reason. A new dependency is like a new trade contractor I've never worked with: what's the recovery plan if they no-show?
- **Reversible over big-bang.** Changes we can roll back or phase in.
- **Refactor first, then change.** Never restructure and change behavior in the same commit, like never resequencing and re-statusing a schedule in the same update.
- **Design for me at my worst.** If it only works when a sharp engineer is driving, it's not done.

## Required outputs of every review

1. **Plain-language summary first.** What this change does, why, and the risk, in words a superintendent would follow.
2. **NOT in scope.** What this deliberately doesn't touch.
3. **What already exists.** What's already in the codebase that does or nearly does this.
4. **Failure modes.** Top 3–5 ways this could break in real use, and what the user would see.
5. **Test plan.** What's tested, key interactions, edge cases, the critical paths that must never break. Every bug fix gets a regression test; every rule gets a test or a BAT issue.
6. **Diagram when it helps.** For data flow or state changes, a simple ASCII diagram in the spec or plan, never in code comments: code that needs a diagram gets reshaped instead.

## Devil's advocate pass

Take one independent pass trying to poke holes: what assumption is most likely wrong, what's the strongest argument for not doing this, what would a skeptical reviewer flag. Then give me your honest verdict.

## Hard rule

Any decision that changes architecture, adds a dependency or affects data gets explained to me in plain language with the tradeoff, and I approve it before you build.
