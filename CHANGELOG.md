# Changelog

All notable changes. The format follows Keep a Changelog; this project uses Semantic Versioning.

## [Unreleased]

### Added
- `count-checks.mjs --remote` now compares the GitHub About text against the measured totals, and CI runs it
  as its own step with the workflow's own read-only token. One of the sibling repositories let a stale total
  sit in its description for several releases; the description lives on the server, so every offline check is
  blind to it. The read retries three attempts with backoff on rate-limit statuses, so a shared-IP limit
  reports as a limit instead of a missing description.

## [0.1.0] - 2026-12-19

Initial release.

### Added
- `index.js`: a DSH plugin that subscribes to `session/event`, and on `turn/end` writes one retro and one skill
  draft per session into a review area (`~/.dsh/retro` by default).
- `retro/core.mjs`: the pure layer — record building, document rendering, containment-checked writes, listing,
  promotion and rejection.
- `scripts/retro.mjs`: the review CLI (`list`, `show`, `apply`, `reject`). Promotion is the only path into the
  live skills directory, and it is a command a person types.
- Optional `GET /retro` / `POST /retro` review route on the Harness web server, inert until
  `RETRO_REVIEW_TOKEN` is set, constant-time compared.
- `tests/retro_test.mjs`: 64 checks against temp directories and a fake ctx.

### Design decisions worth knowing before you use it
- The plugin never writes a rule. It writes a template and asks four questions; promotion of an untouched
  template is refused.
- Session ids are hashed into slugs and every write is containment-checked, so a hostile or malformed id cannot
  escape the review root.
- Unrecognised session event types are counted and ignored rather than acted upon.
- Disabling the plugin removes the subscription entirely; a broken root deactivates it with one log line instead
  of throwing into a live conversation.

### Known gaps, stated rather than papered over
- No model-written summary in this version.
- No retention or rotation of retro files.
- Not yet exercised against a live Harness session; the assertions run against a fake ctx built from the event
  shapes the sibling bridge plugin uses in a real profile. That distinction is load-bearing, and it is the first
  thing to close.
