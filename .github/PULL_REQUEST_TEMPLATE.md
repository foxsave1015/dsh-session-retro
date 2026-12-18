## What does this change make impossible that was possible before?

Name the guard, not the feature. This repository's value is in refusals: promotion blocked, path contained,
route inert. Say which refusal your change adds or removes.

## Which test would fail if you removed it?

```
node tests/retro_test.mjs
node scripts/count-checks.mjs
```

Paste both. A new branch in `retro/core.mjs` with no assertion on it is untested, and "the suite still passes"
is not evidence that it tests anything.

## If this touches the live skills directory

Any code path that can write into `~/.dsh/skills` needs: the refusal before `--force`, the backup of what was
replaced, and a test asserting both. If your change makes promotion automatic, it will be rejected — that is the
one design line this project does not move.
