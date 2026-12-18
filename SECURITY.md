# Security

## The threat this plugin has to live with

Its output becomes the input of future sessions. A skill promoted from a draft is loaded as instruction text, so
anything that lets unreviewed text reach that directory is the actual risk — not data loss, not availability.

The controls, and how they are tested:

| control | where | asserted by |
|---|---|---|
| the event path writes only under the review root | `assertContained` in `retro/core.mjs` | three checks: inside allowed, escaping refused, sibling-prefix (`/a/bc` vs `/a/b`) refused |
| session ids cannot become path traversal | `sessionSlug` (hash-suffixed, leading dots and dashes stripped) | a `../../evil` id produces a safe slug |
| drafts cannot be promoted while still templates | `promoteDraft` | the refusal message is matched |
| live skills are not silently overwritten | `promoteDraft` + `--force` | second promotion refused; with force the replaced copy is kept and readable |
| conversation text stays data | `fence()` — four-backtick fences, 600 character cap | a quote containing ``` cannot break out of its fence |
| the review route is inert without a token | `activate()` | 503 with no `RETRO_REVIEW_TOKEN`, 401 for a wrong token, constant-time compare |
| a capture failure cannot break a session | the `turn/end` handler | malformed events and a broken root produce log lines, never throws |

## Reporting

Open a private report at https://github.com/foxsave1015/dsh-session-retro/security/advisories/new .

What matters in a report: the plugin version, the DSH/Harness version, the exact input that reached disk or the
skills directory, and whether promotion happened automatically or by hand.

## Not in scope

- The plugin never reads credentials, and never sends anything anywhere: no network calls at all.
- It does not protect your retro files. They contain conversation text. If your sessions carry secrets, treat
  `~/.dsh/retro` as a secrets-bearing directory or set `includeAssistantText: false`.
- Retention is manual in 0.1: there is no timer, and deleting the directory is supported.
