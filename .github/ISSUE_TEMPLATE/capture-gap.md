---
name: Capture is thinner than expected
about: A session retro is missing information you need to review
title: "[capture] "
labels: enhancement
---
Which event type you expected, which were seen (the retro lists them), and the DSH version you ran.

The plugin only acts on `turn/end` and `assistant/message`, and records every other event type by name without
trusting it. If a build changed or renamed an event, that is worth knowing — but the fix needs the real event
shape, so paste one from a run rather than guessing at it.
