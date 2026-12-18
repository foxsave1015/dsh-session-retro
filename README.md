# session-retro

A DeepSeek Harness plugin that watches each turn end and writes two things into a **review area**: a mechanical
retro of what the session did, and an empty skill draft for the rule you might want out of it.

It does not write into the live skills directory. That is a separate command you type.

```
~/.dsh/retro/
  retros/<session>.md          what happened: turn counts, event types, the last assistant text, four questions
  drafts/<session>/SKILL.md    a candidate rule, still the template, waiting for you
  replaced/                    copies of live skills that --force overwrote
```

```sh
node scripts/retro.mjs list
node scripts/retro.mjs show sess-9-4f2c1a7b90
node scripts/retro.mjs apply sess-9-4f2c1a7b90      # the only path into ~/.dsh/skills
node scripts/retro.mjs reject sess-9-4f2c1a7b90
```

## Why it refuses to write the rule for you

Because that is the failure mode this workspace already paid for. A model summarising its own session produces
fluent, confident rules — including rules about work it never verified. Those land in the skills directory, get
loaded into the next session, and start shaping behaviour nobody reviewed. You asked me once to keep QQ traffic
out of a DSH session for precisely this reason.

So the split is deliberate:

- **mechanical part, automated**: event counts, timestamps, which event types were seen, the last assistant text
  fenced and truncated. Facts about the session, no interpretation.
- **interpretive part, human**: the retro ends with four questions — what did this session claim to verify and
  which claims have a command behind them, what was asserted without measurement, which single rule would have
  prevented the most rework, and whether that rule already exists somewhere.
- **promotion, explicit**: `apply` refuses an untouched template (`## Rule (fill this in` must be gone), refuses
  to overwrite an existing skill unless you pass `--force`, and keeps a copy of whatever it replaced.

## What it observes

Only extension points that the sibling `dsh-onebot-bridge` plugin uses in a live profile: `ctx.on('session/event', …)`
with `assistant/message` and `turn/end`. Any other event type is **counted and ignored** — an unverified event
name is not a contract, and a plugin that guesses at one will eventually write nonsense into your review queue.

Guards, all of them tested:

- one draft per session, so a 200-turn session does not flood the queue
- session ids are hashed into slugs; `../../evil` becomes a safe name rather than a directory traversal
- every write goes through a containment check that refuses paths outside the configured root
- a failing capture logs once and never throws back into a live conversation
- the optional review route is inert (503) until `RETRO_REVIEW_TOKEN` exists, and compares tokens in constant time
- `enabled: false` means no subscription at all

## Install

In the DSH plugin page, add the repository, or:

```sh
dsh plugin install github:foxsave1015/dsh-session-retro
```

A plugin change applies to sessions after a Harness restart. To review what it captured, run the CLI or set the
token and read `GET /retro` on the Harness web server.

## Tests

```sh
node tests/retro_test.mjs
```

62 checks, offline, against temp directories and a fake `ctx`: no Harness, no network, and nothing is ever
written to the real skills directory by the suite. The refusal paths are asserted by their error text, because a
guard whose message is wrong is a guard people route around.

## Limits, stated

- It captures from **session events**, not the transcript store. If a build stops emitting an event type, that
  session's retro gets thinner rather than wrong — and the retro itself lists which event types were seen, so
  you can tell the difference.
- It does not call a model. A `summarizeWithModel` path is planned; it is not implemented, and the retro says so
  in its own header rather than pretending otherwise.
- Quality of a promoted skill is your judgement. This tool's job is to make sure the question gets asked while
  the session is still recent.

## License

MIT.
