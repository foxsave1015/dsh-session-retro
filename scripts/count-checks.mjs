// Measure what the suite actually runs, then hold the documents to it.
//
//   node scripts/count-checks.mjs
//
// The sibling repositories each published a stale total at least once, and one of them shipped a whole test
// suite that no CI step ever executed. Both failure modes are cheap to prevent and neither prevents itself,
// so this script re-runs everything and fails the build on a mismatch.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

const suites = readdirSync(path.join(ROOT, 'tests'), { withFileTypes: true })
  .filter(entry => entry.isFile() && /_test\.mjs$/.test(entry.name))
  .map(entry => path.join('tests', entry.name))
  .sort()

if (!suites.length) {
  console.error('no test files found under tests/; the suite list is not a substitute for running them')
  process.exit(1)
}

const rows = []
for (const suite of suites) {
  const result = spawnSync(process.execPath, [path.join(ROOT, suite)], { encoding: 'utf8', timeout: 300_000 })
  const checks = (result.stdout.match(/^ {2}ok {2}/gm) ?? []).length
  const failed = (result.stdout.match(/^ {2}FAIL {2}/gm) ?? []).length
  rows.push({ suite, checks, failed, ok: result.status === 0 })
  if (result.error) console.error(`  ${suite}: ${result.error.message}`)
}

const total = rows.reduce((sum, row) => sum + row.checks, 0)
console.log('measured, not remembered:')
for (const row of rows) console.log(`  ${String(row.checks).padStart(4)} checks  ${row.suite}${row.ok ? '' : '   <- NONZERO EXIT'}`)
console.log(`  ${String(total).padStart(4)} total across ${rows.length} suites`)

const problems = rows.filter(row => !row.ok).map(row => `suite exited non-zero: ${row.suite}`)
for (const row of rows) {
  if (row.failed) problems.push(`${row.suite} reported ${row.failed} failing assertion(s)`)
}

// a suite that exists but is never run in CI is coverage the documents promise and the pipeline withholds
let workflow = ''
try {
  workflow = readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8')
} catch {
  problems.push('no .github/workflows/ci.yml found: nothing enforces these tests')
}
for (const row of rows) {
  const spelled = row.suite.split(path.sep).join('/')
  if (workflow && !workflow.includes(spelled)) problems.push(`${spelled} is measured here but no CI step runs it`)
}

// documents may only quote totals that were just measured
const DOCS = ['README.md', 'CHANGELOG.md', 'DISCLAIMER.md']
const CLAIM = /(\d[\d,]{1,4})\s+(?:offline\s+)?(?:self-)?checks/gi
for (const file of DOCS) {
  let text
  try { text = readFileSync(path.join(ROOT, file), 'utf8') } catch { continue }
  for (const match of text.matchAll(CLAIM)) {
    const value = Number(match[1].replace(/,/g, ''))
    if (value < 10) continue // prose numbers like "four questions" are not totals; only counts of checks are
    const line = text.slice(0, match.index).split('\n').length
    if (value !== total) problems.push(`${file}:${line} claims ${value} checks; the suite measures ${total}`)
  }
}

// every path the manifest promises must exist: a published package that advertises a file it does not ship is
// the same class of defect as a document quoting a number nobody measured
let manifest
try {
  manifest = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
} catch (error) {
  problems.push(`package.json unreadable: ${error.message}`)
}
if (manifest) {
  for (const entry of manifest.files ?? []) {
    if (entry.includes('*')) {
      problems.push(`package.json files entry "${entry}" uses a glob; ship explicit paths so this check can see them`)
      continue
    }
    if (!existsSync(path.join(ROOT, entry))) problems.push(`package.json promises "${entry}" in files, but it is not in the tree`)
  }
  for (const [bin, target] of Object.entries(manifest.bin ?? {})) {
    if (!existsSync(path.join(ROOT, target))) problems.push(`bin "${bin}" points at ${target}, which is not in the tree`)
  }
  const declared = new Set(manifest.files ?? [])
  for (const required of ['index.js', 'retro/core.mjs', 'scripts/retro.mjs', 'README.md', 'DISCLAIMER.md', 'LICENSE', 'cordis.patch.yml']) {
    if (existsSync(path.join(ROOT, required)) && !declared.has(required)) problems.push(`${required} exists but is not in package.json files: it will be missing from the published package`)
  }
}

// The About text on GitHub is a claim like any other. It lives on the server, so nothing in this repository
// can see it rot: one of the sibling repositories let a stale total sit in its description for several
// releases. Opt in with --remote (needs network, so it must not join the offline default) and CI runs it as
// its own step.
if (process.argv.includes('--remote')) {
  const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20 }
  const asNumber = token => (/^\d+$/.test(token) ? Number(token) : WORDS[String(token).toLowerCase()])
  let repo = null
  let lastStatus = 0
  let lastBody = ''
  let fetchError = ''
  // try/catch wraps only the network read: a bug in the comparison below must not be reported as "could not
  // read the description" — the sibling repositories have a shared scar tissue about that failure mode.
  try {
    // CI hands this step its own token (github.token: read-only, expires with the run). Shared runner IPs
    // hit GitHub's unauthenticated rate limit, and the 403 body carries no description field, which in the
    // sibling suite surfaced as a misleading "got none". Three attempts with backoff; no-cache because a
    // control run once read a stale description right after it was changed and the check passed a lie.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN ?? ''
      const response = await fetch(`https://api.github.com/repos/foxsave1015/dsh-session-retro?cb=${Date.now()}`, {
        headers: {
          accept: 'application/vnd.github+json',
          'user-agent': 'dsh-session-retro',
          'cache-control': 'no-cache',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        signal: AbortSignal.timeout(15_000),
      })
      lastStatus = response.status
      lastBody = await response.text()
      try { repo = JSON.parse(lastBody) } catch { repo = null }
      if (response.ok && String(repo?.description ?? '')) break
      if ([403, 429, 500, 502, 503].includes(response.status)) await new Promise(resolve => setTimeout(resolve, 3000 * (attempt + 1)))
    }
  } catch (error) {
    fetchError = error.message
  }
  const description = String(repo?.description ?? '')
  if (!description) {
    problems.push(fetchError
      ? `--remote could not read the repository description: ${fetchError}`
      : `--remote could not read the repository description (http ${lastStatus}): ${(lastBody || '').slice(0, 160)}`)
  } else {
    for (const match of description.matchAll(/(\d+|[a-z]+)\s+offline\s+checks/gi)) {
      const value = asNumber(match[1])
      if (value !== total) problems.push(`the repository description claims ${match[1]} offline checks; this repository measures ${total}`)
    }
    console.log(`remote: description claims checked against ${total} checks`)
  }
}

if (problems.length) {
  console.log('\nCOUNT CHECK FAILED')
  for (const problem of problems) console.log(' - ' + problem)
  console.log('\nfix the document or the CI step; do not edit this script to forgive a wrong claim.')
  process.exit(1)
}
console.log(`\nevery quoted total matches the measured ${total} checks across ${rows.length} suites, and CI runs each of them`)
