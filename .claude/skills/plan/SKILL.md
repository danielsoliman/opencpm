---
name: plan
description: Turn an approved spec into a plan, a Linear document with the build strategy (files affected, PR cut, sequence, risk and proof per step) that must be approved before any source edit. Use when the user says "plan this", "/plan", "let's plan the build", or hands over an approved spec. Runs after /spec and before /build; reads code, writes only the plan.
---

# /plan — the build strategy, approved before the build

The spec says *what* and *why*; the plan says *which files, in what order, proven how*. Read `PIPELINE.md` first. This skill writes one Linear document, `Plan: <title>`, and touches no source.

Not Claude Code's plan mode: the Linear document is the plan; the owner's review at `/closeout` is the check.

## Phase 0 — Input check

- **The spec:** the feature's `Spec:` document, approved. Otherwise stop and point at `/spec` (or at `approve spec <slug>`).
- **A later phase:** an approved `Spec <n>:` with no `Plan <n>:` yet. The plan is `Plan <n>:`, on the phase's issue.
- **Staged work:** if the spec stages its work, plan one stage per slug. Approval of one stage never covers the next.

## Phase 1 — Read the code the spec cites

Open every file the spec names and confirm it says what the spec says. Cite paths and line numbers. Never ask a question a search could answer. Build two lists: what the spec assumed correctly, and what drifted since.

## Phase 2 — Interview the engineer

The engineer is the owner. One question at a time, only where the code leaves a real choice:

- Where does the PR cut go: what is the smallest first PR that is green, reviewable and useful on its own?
- Which steps can't be reordered, and why?
- What is the proof for each step: a test command, a golden diff, a P6 comparison on a fixture?
- What's the recovery if a step lands wrong: revert the commit, or is it entangled?

## Phase 3 — Draft

Draft the plan as a Linear document on the feature's issue, titled `Plan: <title>`, laid out as `PIPELINE.md` says, and hand the owner its link. Write only what the spec lacks; reference spec sections by heading rather than restating them. Sections, in order:

```markdown
Model: Opus unless noted.

## Files affected
Explicit paths. /closeout diffs the PR against this list; anything not here is a departure.

## Generated files to regenerate
Which generators run and what they write. Never hand-edited.

## Do Not Touch
By reference to the spec, plus anything Phase 1 found.

## PR decomposition
- [ ] PR 1 — <title>: <one line of what it proves>
- [ ] PR 2 — …

## Work sequence
Steps grouped under their PR (### PR 1, ### PR 2…). Each step: the files it touches, one line
of why it must follow the step before, the risk (what breaks and what the owner would see),
and the proof: the exact command or artifact. A proof of `pnpm test` is the feedback loop;
/build won't run it twice.

## Test plan
New tests, regression tests, the critical paths that must never break. Every rule the spec
makes has its test named here, or its CPM issue.

## Council review
(only when Phase 5 ran)

## Departures
(empty at approval; /build appends here before the commit that departs)
```

## Phase 4 — Devil's advocate

Run the **Devil's advocate pass from `/eng-review`** against the draft, that section only. What assumption is most likely wrong? What's the strongest case for a different cut? What would a skeptical reviewer flag? Fold the answers in.

## Phase 5 — Council

Run the `council` skill against the draft: three delegates from three providers read the plan, the spec and the files the plan names, read-only, and each scores it out of 10. `council` is an owner-level skill (`~/.claude/skills/council`); a session without it says so and skips the phase.

**Skip it for a small plan:** one PR, and no step changes a contract (the schema, the grammar, a diagnostic code, the compiled JSON, an import or export format). Two or more PRs, or any contract change, gets a council. Say in the walk-through whether it ran and why.

Mechanics: write the plan to `.scratch/<slug>/plan.md` (never committed) and send every delegate the same brief: the exported plan, the spec exported beside it, the **Proof rules** below, and four asks: the assumption most likely wrong, the reader the file list missed, the strongest case for a different cut, a score out of 10. Fold the findings in; disagree with evidence where a finding would grow the plan past the spec. A second round only if the cut or the file list changed; two rounds at most. Record the rounds table under `## Council review`.

## Phase 6 — Walk through, stop, approve

Walk the owner through the plan section by section in plain language, give the document's link again, then **stop**. Approval is the literal phrase `approve plan <slug>`; on it:

1. Under the feature's issue, create one sub-issue per PR in **PR decomposition** (label `Feature`, status Todo), set each as blocked by the one before it when the sequence requires it, and write each key on its checklist line (`- [ ] PR 1 (CPM-21) — …`).
2. Run the approval steps in `PIPELINE.md` and move the feature's issue to **Build**.

## Hard rules

- No source edits, no generator runs, no test writing. The plan describes; `/build` does.
- Every path in Files affected exists or is named as new; no "and related files."
- If the spec turns out to be wrong in a way that changes the design, stop: that's a spec revision, not a plan-time patch.

## Proof rules

Every plan meets these. Most were learned in Loft's builds (`~/dev/loft/.claude/skills/plan/SKILL.md` has the incidents).

- **The file list comes from a grep for every reader.** Before a step changes or retires something, grep for every reader: `src/`, tests, package barrels (`src/index.ts`), comment text that names it, specs that quote it, and generated files. When a step *adds* an export, open the barrels by path: the name isn't in them yet, so a grep finds nothing. When a step adds a variant to a union, grep for the union's name: every exhaustive switch over it is a reader. A feature's last step greps for its own issue key.
- **Each acceptance criterion goes in the step that makes it reachable,** not the step that creates its test file. For every AC in a step's test list, name the function that produces it and confirm that function exists by the end of that step. lang-v0 broke this twice (Departure 2: project-file checks placed before `parseProject`; Departure 6: AC 58's B0913 placed before `compile`).
- **The file list also names the lists that enumerate what a step adds:** `tsconfig.json` includes and paths, package export maps, any allow list.
- **A plan that relies on what a tool does confirms it on the pinned version first.** Read the pinned version's source or run it before the plan names it as the mechanism.
- **A generated fixture is never the only oracle.** A fixture written by the code under test pins that code's bugs. Pair it with direct tests of the rules, a positive probe of every case, and a specific expected diagnostic code for every negative probe. A stand-in for an outside program sends exactly what the real program sends.
- **P6 is the oracle for dates.** A step that changes what the compiler computes is proven against the dates and float P6 stored in the anonymized real fixtures, not only against a golden OpenCPM wrote.
- **Tests that share a comparison get one file for it,** named in the plan.
- **Before a plan names the test file that holds a check, it confirms that file's package can import everything the check reads.** `@opencpm/lang` never imports a format package, so a check that needs an importer lives in the format package.
- **A default is proven read by moving it,** never by grepping for its value: change it and watch every reader follow.
- **Size and speed are proven at schedule scale.** Every step that adds a compiled output or a lookup names one test at 20,000 activities against 2,000 (linear, never quadratic), split across many files, not one. A timer counts only once it has failed on the slow version.
- **A reading only the owner can take** (a P6 import on his machine, a scheduler's eyes on output) gets its own checkpoint in the plan, never folded into a PR that otherwise ships on its own proofs.
