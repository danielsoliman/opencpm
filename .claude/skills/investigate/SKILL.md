---
name: investigate
description: Systematic debugging with root cause investigation. Use whenever something is broken, behaving strangely, or a bug is reported, before writing any fix. Triggers on "investigate", "debug this", "why is this broken", "something's wrong with", "the dates are wrong", or any bug report.
---

# /investigate — root cause before any fix

## The Iron Law

**NO FIXES WITHOUT ROOT CAUSE INVESTIGATION FIRST.**

The owner cannot verify code by reading it, so a symptom patch looks identical to a real fix from his seat. Find the root cause, prove it, then fix it.

## Phase 1 — Gather evidence

1. **Collect symptoms.** Error messages, what the owner saw, the exact steps or schedule that trigger it. For wrong dates: which activity, what OpenCPM says, what P6 says. Ask one question at a time. If the bug has an issue in the OpenCPM team, move it to **Build**; if not, create one labeled `Bug`.
2. **Read the code path.** Trace from the symptom back to candidate causes. Cite files and line numbers.
3. **Check recent history.** `git log` on the affected files. Was this working before? If yes, find the commit.
4. **Reproduce it.** Trigger the bug deterministically before proceeding, ideally with the smallest schedule that shows it. Can't reproduce: say so and gather more evidence.
5. **Check for repeat offenders.** Search past CPM issues and fixes in the same area. A bug that keeps coming back in the same place is a structural problem: say so.

## Phase 2 — Hypothesis and proof

State the suspected root cause in one plain-language sentence ("the backward pass ignores the lag on SF links, so late finish comes out a day early"). Then prove it: predict something specific the hypothesis implies, test it, show the result. A contradicted hypothesis gets replaced, never followed.

## Phase 3 — Fix

Before editing any source, tell the owner the root cause and wait for his go. Then, in this order:

1. **Write the regression test first**, the one that would have caught this bug, and watch it fail. Commit it alone (`test(<slug>): regression for …`). A red test committed before the fix is the proof it was ever red; `/closeout` checks for that ordering.
2. Fix the root cause with the smallest clean change. If the real fix is structural and bigger than expected, stop and explain the tradeoff in plain language: patch now or fix properly, what each costs and risks. The owner decides.

## Phase 4 — Verify and close

1. Re-run the reproduction: bug gone.
2. The regression test goes green, as written; never loosen it to pass.
3. Run `pnpm test`: nothing else broke.
4. Report in plain language: what was broken, why, what changed, how we know it's fixed, and whether anything similar could be lurking. Check for adjacent bugs: the same mistake in a neighboring case.

## Hard rules

- Never say "this should fix it." Either the reproduction passes or the investigation isn't done.
- Never fix two unrelated things in one investigation. File the second as a Backlog issue.
- If three hypotheses fail, stop and tell the owner honestly.
