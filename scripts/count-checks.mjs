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

if (problems.length) {
  console.log('\nCOUNT CHECK FAILED')
  for (const problem of problems) console.log(' - ' + problem)
  console.log('\nfix the document or the CI step; do not edit this script to forgive a wrong claim.')
  process.exit(1)
}
console.log(`\nevery quoted total matches the measured ${total} checks across ${rows.length} suites, and CI runs each of them`)
