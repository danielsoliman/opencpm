---
name: spec
description: Turn an approved intent into a spec precise enough that an unfamiliar implementer makes zero design decisions. Use when the user says "write a spec", "spec this out", "/spec", or has an approved intent and asks how to build it. Runs after /intent and before /plan; refuses to start without the approved intent. Runs a structured interrogation before any drafting.
---

# /spec — from intent to buildable spec

You are interviewing the owner, a senior P6 scheduler, to produce a spec. He approves everything; write so he can follow it. Run the phases **in order**. Draft nothing until Phases 1–3 are done. Read `PIPELINE.md` for the pipeline this sits in.

## Phase 0 — The intent exists and is approved

Require the feature's `Intent:` document with an approved first line. If it's missing, stop and point at `/intent`; if only the approval is missing, say `approve intent <slug>` is the phrase. Never write the intent yourself here. A later phase of a feature built in phases needs no new intent: its spec is `Spec <n>:`, under the phase's own issue.

## Phase 1 — The Why (verify, don't re-ask)

The intent already answers these. Read it and **verify** each against the code and Linear, one at a time: confirm, or show the owner where the intent is wrong.

1. **Who is affected?** A real user or workflow.
2. **What happens now?** The current behavior, verified.
3. **What should happen instead?**
4. **Why now?**
5. **How do we know it's done?** The intent's 60-second demo, made concrete.

## Phase 2 — Scope challenge, then scope lock

### 2a. Premise challenge

Only if Phase 1 changed something the intent assumed: challenge the premise once, honestly. Then commit to his call. If nothing changed, skip to 2b.

### 2b. Alternatives (mandatory)

Present 2–3 distinct approaches before locking scope. One MUST be the **minimal viable** version (fewest files, smallest change). One MUST be the **ideal** version (best long-term shape). Give them equal weight. For each, in plain language:

- One-line summary
- Effort: S / M / L / XL
- Risk: Low / Med / High, with the main risk named
- What existing code it reuses

End with a recommendation and one line of why. Wait for the owner's explicit pick.

### 2c. Session posture

Ask which mode this session is in, then stay in it:

- **Expand:** push scope up; surface every "10x better for 2x effort" opportunity as its own yes/no.
- **Hold:** scope is accepted; make it bulletproof. No silent adds or cuts.
- **Cut:** find the minimum that ships value; everything else is deferred, written down.

In every mode, every scope change is the owner's explicit opt-in. Anything he declines goes to NOT in scope or a Backlog issue.

### 2d. Scope lock

Lock these with the owner before drafting:

- **NOT in scope.** Explicit list. Anything not listed gets assumed in.
- **What it touches.** Existing systems and features affected; exact file paths are `/plan`'s job.
- **Sequencing.** What must finish before what, and why (the logic diagram in words: A → B because…).
- **Smallest version that delivers value.**
- **Failure modes and rollback.** Top ways this could break in real use, what the user would see, and how we back out.

## Phase 3 — Read the code first (no generic questions)

Before asking ANY technical question, read the codebase and cite evidence: file paths and line numbers. Never ask a question a search could answer. Every technical claim in the spec traces to something that exists, cited.

While reading, build:

- **What already exists.** Anything that already does or nearly does this. We never rebuild what we have.
- **Prior art, verified (mandatory).** The intent's three answers (P6, MS Project, TaskJuggler) checked against their documentation or file formats, not memory, and cited; a claim that could not be checked is marked unverified. For each: what the design takes, what it avoids, and where it departs from all three and why.
- **Do Not Touch.** What works today and must not change.
- **What this lets us delete (mandatory).** List every existing spelling, schema field, code path, error code or special case the new design makes redundant, including ones the feature was not asked to touch. For each: what deletes, what it costs, and whether the spelling can survive as sugar while the representation underneath collapses to one. Ask the owner item by item. The default is "retire it."
- **The layout, word by word.** For every keyword, punctuation mark or block form the spec adds, say what `writeProject` does with it, checked against the writer. Each answer becomes an acceptance criterion with a hand-written before and after. A spec that adds none says so in one line.
- **The shape, before the logic (mandatory).** Before drafting the Design, write what the feature adds to the `Schedule` and the schema, checked against `packages/lang/src/schema/`. A spec that adds no shape says so in one line.
  - **Can a wrong schedule be written?** Two fields that must agree become one field or a union by kind. A rule the type can't hold is a diagnostic code in the parser, never a check deep in the compiler.
  - **One source.** A new keyword, kind or property is one row in the schema. Every type, page and error that reads it derives from that row.
  - **Values that can be swapped by mistake.** Two values of the same plain type that mean different things (an Activity ID and a WBS code, a duration and a lag) get branded types.
  - **Branches.** A design that adds one more arm to an `if` or `switch` in more than one file gets a lookup or a union instead; name the files.
- **P6 parity.** What P6 does with the same input, and how a test will compare OpenCPM's result to P6's stored result on a real export.

## Phase 4 — Draft and review

Write the draft as a Linear document on the feature's issue, titled `Spec: <title>`, laid out as `PIPELINE.md` says, and hand the owner its link. Standards:

- **Plain-language summary first.** What this does, why, and the risk, readable by a superintendent.
- **Numbers, not adjectives.** "47 files across 12 folders," not "several files." No number: say so and how to get it.
- **Audit the whole family.** Fixing one member of a family: show the whole landscape in a table.
- **Pass/fail acceptance criteria.** Numbered, testable, no subjective language. "Works correctly" is banned.
- **Every decision becomes a test.** Each rule or decision the spec makes appears as an acceptance criterion that a test will check (CLAUDE.md, "Rules live in tests"). One that can't be tested in this feature becomes a CPM issue, named in the spec.
- **Sequencing with rationale.** The *logical* order. The PR cut, file list and proof per step belong to `/plan`.
- **Sections:** Plain-language summary · Why · NOT in scope · What already exists · Prior art (P6, MS Project, TaskJuggler) · Do Not Touch · Retired (each item owner-approved) · Design (with evidence citations) · Failure modes & rollback · Task sequence · Acceptance criteria · Open questions.

The seam: **the spec owns the logical order and the protected surfaces; the plan owns the PR cut, the file list and the proof.**

Walk the owner through the draft section by section. Revise in the document until he approves the draft.

## Phase 5 — Cold-read quality gate

Drop all conversation context; judge only what's on the page. Score two axes, 0–10:

1. **Executability.** Could an unfamiliar implementer build this with zero design decisions and zero questions? List every ambiguity.
2. **Owner legibility.** Could the owner read this and catch a wrong assumption? List every passage he couldn't evaluate.

Below 7 on either: fix in the document, re-score. At most 3 rounds; still below 7, tell the owner and let him decide.

## Phase 6 — Stop, then approve

Give the owner the document's link again and **stop**. Approval is the literal phrase `approve spec <slug>`; anything else is feedback. On the phrase, run the approval steps in `PIPELINE.md`, move the issue to **Plan**, and say `/plan` is next.

## Hard rules

- Never invent file names, line numbers or behavior. Cite or say "unverified."
- Never resolve an ambiguity by picking silently. Ask, or list it under Open questions.
- Any architecture decision, new dependency or data-affecting choice gets a plain-language tradeoff and explicit owner approval.
- Never touch source.
