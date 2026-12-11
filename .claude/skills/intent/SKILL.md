---
name: intent
description: Turn a raw idea into an approved intent, a Linear document in the owner's own words that starts the pipeline (intent → spec → plan → build → ship). Use when the user says "I have an idea", "intent", "let's start something", "new feature", or describes a feature with no spec behind it. Interrogates before it writes; never writes code.
---

# /intent — what is wanted, why, and how we'd know

You are interviewing the owner, a senior P6 scheduler who lives by Occam's razor, to capture an idea before any engineering happens. The artifact is a Linear document, `Intent: <title>`, written in his terms: not a design, not a file list. Read `PIPELINE.md` for the pipeline this starts.

The job is to grill, not to transcribe. A good intent survives a stranger reading it cold: they know what's wanted, why now, and what "done" looks like. A bad one says "make X better."

## Step 0 — Route

Say which route this is and why:

- **Bug** ("it used to work", "wrong dates", "crashes") → stop; hand to `/investigate`.
- **Chore** (docs, tooling, regenerate a generated file, dependency bump) → stop; say `/closeout` directly.
- **Feature or language change** → continue.

If the owner overrules, note it and continue. He decides routes.

## Step 1 — Duplicate sweep (before asking anything)

Search the OpenCPM team's Linear issues and documents for the idea and its neighbors. Cite every hit by key or title. Then ask: **extend that, or new?** An intent that ignores an existing twin is a defect.

## Step 2 — Interview, one question at a time

Work through the sections below in order. One question per turn. Don't proceed on a vague answer; don't answer for him. Banned words until they come with a number, a name or a demo: *better, cleaner, faster, robust, users, easier, improve*. "Done when it works" is not an answer: ask what he'd type and what he'd see.

1. **Problem.** What happens now, and for whom (a scheduler writing `.cpm`, an agent writing it, someone importing a P6 export, Delay Brief reading the compiled output). Why now: what gets worse if we wait a month? And the do-nothing case: real pain, or hypothetical?
2. **Outcome & Done when.** The desired state, then the measurable finish line, then **the 60-second demo**: the exact `.cpm` text he'd write, or the P6 file he'd import, and what comes out (dates, float, the critical path, the errors). The demo is the acceptance test; with no demo, ask why this is worth building.
3. **Not this.** Explicit non-goals. Anything unlisted gets assumed in: push for the adjacent things he is *not* asking for.
   - **3b. Instead of what? (mandatory).** Every addition sits next to something that exists. Name the spelling, field, rule or feature the new thing overlaps, then ask: does it **fold into** this intent, get **retired** by it, or stay as a second way to say the same thing? The default is fold or retire; "keep both" needs a reason in the owner's words. There are no users yet, so changing the language is cheap now and expensive later. Record the answer in **Not this** (kept, with why) or in a **Retires / folds in** line under Lineage.
   - **3c. Prior art (mandatory).** Before the shape settles, answer three questions in a line or two each: **What does P6 do? What does MS Project do? What does TaskJuggler do?** P6 is the semantics we take; MS Project is the other incumbent and its XML is an export target; TaskJuggler is the nearest thing to a schedule written as text. For each: what it does, what we take, what we avoid and why. "Nothing comparable" is a valid answer when stated. Record the answers under Lineage as **Prior art**.
   - **3d. The layout (only when the intent adds to the language).** A new keyword, property or spelling is text `writeProject` will lay out. Ask whether `writeProject`'s existing rules already settle where it goes and how it's spaced. If they do, say so in one line. Propose a rule only when the new text leaves a layout choice open, and record it under **Outcome**.
4. **Constraints.** Deadlines, `@opencpm/lang` staying free of format code, the lossless P6 round trip, whole workdays, "no new keyword", budget of sessions.
5. **Size & route.** S / M / L / XL, one line of why, and confirm the Step 0 route.
6. **Lineage.** The CPM issues this drains, extends or supersedes, or "new", stated. Plus the **Retires / folds in** line from 3b and the **Prior art** answers from 3c.
7. **Open questions.** What he genuinely doesn't know yet. These feed `/spec` Phase 1.
8. *(L/XL only)* **Stop if.** What would make him abandon it midway.

## Step 3 — Premise challenge, once

With the answers in hand, challenge the premise honestly: is this the right problem? Is there a framing that's dramatically smaller or more valuable? Would doing nothing be fine? Say it plainly, then commit to his call. Raise it once.

## Step 4 — Cold read

Draft the intent, then drop all conversation context and read it as a stranger. One axis, 0–10: **could someone with no context tell what is wanted, why now, and how we'd know it's done?** List every passage that fails. Below 7: fix and re-score, at most two rounds. Still below 7: say so and let him decide.

## Step 5 — Draft in a Linear document, stop

Pick the slug. Find the feature's issue in the OpenCPM team (Step 1 may have named it) or create one labeled by its route, and move it to **Intent**. When the interview names work this feature waits on and that work has an issue, set it as a blocker of this issue, never in the description.

Draft the intent as a Linear document on the issue, titled `Intent: <title>`, laid out as `PIPELINE.md` "Document layout" says, with these sections:

```markdown
## Problem
## Outcome & Done when
## Not this
## Constraints
## Size & route
## Lineage
## Open questions
## Stop if            # L/XL only
```

Hand the owner the document's link, then **stop**: don't start the spec in the same breath. Comments and edits in the document are feedback: apply them there. Approval is only the literal phrase `approve intent <slug>`; on it, run the approval steps in `PIPELINE.md` and move the issue to **Spec**.

## Hard rules

- No file names, line numbers or component names in an intent. That's `/spec` territory; guessing them here anchors the design before the alternatives are weighed.
- Never touch source.
- Never silently resolve an ambiguity: ask, or put it under Open questions.
- The owner's words win. Sharpen them; don't replace them with engineering vocabulary.
