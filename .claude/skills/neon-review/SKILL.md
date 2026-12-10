---
name: neon-review
description: Ask Gemini Neon (through the Antigravity CLI) for an independent one-shot review of a spec, a plan, or another exported draft, the reviewer the pipeline's document gates use, or, when the owner asks for a Neon pass by name, of a diff or a commit. The PR diff at /closeout goes through neon-loop, not this skill. For a review by Claude itself, use /eng-review.
---

# Neon Review

Use Gemini Neon as an independent one-shot reviewer of a document: a spec or plan exported from its Linear document to `.scratch/<slug>/<stage>.md` (`PIPELINE.md`, "Review"), or a design note. Reach for this skill on a diff only when the owner asks for a Neon pass by name.

## The route

Neon runs through the council skill's `agy-review` script (`~/.claude/skills/council/scripts/agy-review`). It locks Neon to read-only access inside the repo: list, read and search files, nothing else. Neon cannot run `git`, tests or probes, so everything it must see that is not a file (a diff, a log, test output) goes into a file under `.scratch/` first, and the brief names that file.

```bash
ROOT="$(git rev-parse --show-toplevel)"
mkdir -p "$ROOT/.scratch"
DIR="$(mktemp -d "$ROOT/.scratch/neon-review.XXXXXX")"
cat > "$DIR/prompt.md" <<'BRIEF'
# (the prompt, from the template below)
BRIEF
~/.claude/skills/council/scripts/agy-review --model gemini-4-neon-high "$ROOT" "$DIR/prompt.md" \
  > "$DIR/report.md" 2> "$DIR/err.log"
```

Name files by their path from the repo root. Neon's search skips git-ignored files, but it reads one by exact path, so `.scratch/...` works when the brief spells it out.

## Writing the prompt

Lead with the target, then the context that stops false findings, then the stance:

```text
You are performing an independent REVIEW. Do not edit any files.

Repo: <absolute path>.
Review target: <the exported doc's path, or .scratch/.../change.diff and log.txt>. Read it first.

CONTEXT YOU NEED, because the target is misleading without it:
  <what was deliberately deleted, rescoped or deferred, and an explicit
   instruction not to report it as a regression or a missing feature>
  <what the code or plan is supposed to do NOW, in numbered points>

FOCUS HARDEST ON:
  <the two or three places you actually suspect>

Prioritize findings over summary. For each finding give: severity (critical/major/minor/nit),
file and line reference, the concrete failure mode (inputs/state -> wrong behaviour), and a
suggested fix direction. If there are no substantive findings, say so plainly and name the
residual test gaps.
```

The context block is what earns the review. Without it, a deliberate deletion comes back as a regression. Since Neon cannot run probes, a claim that needs one comes back unverified: run it yourself before relaying it.

## Mechanics

- Pin `--model gemini-4-neon-high` on every call; use a newer high-effort Neon when it ships (`agy models`).
- Reviews run several minutes. Pass an explicit `timeout`, or run in the background and read the report when it lands.
- Capture stderr separately. A failure prints an `agy-review:` line there and exits non-zero, often with an empty report that looks like "no findings".
- Check the exit code and the report's line count before reading it as a result.

## Reporting back

Inspect the cited code or document yourself before relaying any finding. Separate confirmed issues from suggestions you did not verify, and say which is which: confirmed defects, design decisions for the owner, and claims you could not reproduce.

If Neon finds nothing, say so and name the target it inspected. If `agy` is not installed or the command fails, report the error and offer to review directly instead.
