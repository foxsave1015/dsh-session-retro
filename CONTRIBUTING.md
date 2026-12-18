# Contributing

Three rules carry this repository.

1. **A guard must be shown refusing.** Every refusal in `retro/core.mjs` — the untouched-template block, the
   overwrite block, the containment check, the unsafe-slug check — is asserted by its error message, not just by
   a non-zero exit. Change a guard and a test should go red; add a guard without a test and it is decoration.
2. **Nothing writes to the live skills directory from the event path.** If you want the plugin to auto-apply a
   rule, that is a different product, and it is the exact failure mode this one exists to avoid. Discuss it in an
   issue before building it.
3. **Numbers in documents are measured.** `npm run test:counts` re-runs every suite, checks that CI runs each
   one, and fails when a document quotes a different total. Fix the document.

## Layout

```
index.js              the plugin: subscribe, record, write drafts
retro/core.mjs        pure layer: slugs, containment, rendering, promotion
scripts/retro.mjs     review CLI: list / show / apply / reject
scripts/count-checks.mjs
tests/retro_test.mjs  62 offline checks against a fake ctx
```

No runtime dependencies, Node 18+. The plugin's only external surface is the DSH `ctx` object; keep it that way
so the suite can run without a Harness.

## Adding a check to the suite

Prefer a case that would fail if the guard were removed. A useful question: if I deleted this line of `core.mjs`,
which assertion turns red? If the answer is "none", the assertion is describing the code rather than protecting
it.

## Event types

Only `turn/end` and `assistant/message` are acted on, because those two are confirmed in use by the sibling
bridge plugin in a live profile. If you find another event type that carries useful signal, add it with a test
that feeds the real shape, and record it in the README limits section.
