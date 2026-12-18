# Disclaimer

**Experimental plugin. It changes what future sessions are told, so treat every part of it as something you
reviewed.**

## What it is

A DSH plugin that, after each turn ends, writes a mechanical record of the session and a *template* skill draft
into `~/.dsh/retro/`. Nothing enters `~/.dsh/skills/` until you run `retro apply`.

## Why the review step exists

Automated self-improvement is where prompt pollution comes from. A model summarising its own conversation
produces fluent rules about work it never verified; those rules get loaded into the next session and start
shaping behaviour nobody read. This plugin therefore splits fact-capture (automated) from rule-writing (human)
and refuses, in code, to promote an untouched template.

## What it stores, and where

- `~/.dsh/retros/<session>.md` — counts, event types seen, and up to 600 characters of the session's last
  assistant text.
- `~/.dsh/retro/drafts/<session>/SKILL.md` — the draft.
- `~/.dsh/retro/replaced/` — copies of live skills that a `--force` promotion overwrote.

Conversation text is the user's and the agent's. If your sessions contain secrets, those secrets can be copied
into the retro file. **Do not enable this plugin on a workspace that handles credentials you would not put in a
plain text file**, or set `includeAssistantText: false`.

Deletion is manual: there is no retention timer in v0.1, and the whole tree is one directory you can remove.

## The review route

`GET /retro` on the Harness web server lists drafts; `POST /retro {action:"apply"|"reject"}` acts on one. It is
inert (503) until `RETRO_REVIEW_TOKEN` is set, and the comparison is constant-time. The route can write into the
live skills directory, so it is off by default in the sense that it does nothing without a token — put the token
somewhere it will not be logged, and do not expose the Harness port.

## What it cannot tell you

- Whether a rule is *correct*. It asks you the question; it does not answer it.
- Whether the session actually verified its claims. The retro lists which event types were seen so you can tell
  a thin capture from a confident one, but the judgement is yours.
- Anything about sessions that were not running while the plugin was active. It does not read old transcripts.

## Unsupported behaviour, listed rather than hidden

- No model-written summary yet. The retro header says so in its own text.
- No retention or rotation.
- Event types other than `turn/end` and `assistant/message` are counted, never acted on. A DSH update that
  renames an event produces a thinner retro, not a wrong one.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.
