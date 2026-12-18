// Pure layer of the session-retro plugin: no DSH types, no network, no agent. Everything that decides what
// gets written, and where, lives here so it can be tested without a running Harness.
//
// The safety posture, stated before the code:
//   - This module never writes into the live skills directory. It writes drafts. Promotion is a separate,
//     explicit call (the CLI), and it refuses to overwrite without force.
//   - Every path is confined: a draft name, a session id or an assistant quote that tries to climb out of the
//     draft directory is rejected rather than sanitised by replacement, because a replaced "../" in a slug
//     still reads as a filename a human will trust.
//   - Conversation text is data. It is fenced and length-capped when embedded, and the retro template never
//     instructs a future agent to obey anything inside it.

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export const DRAFT_SUBDIR = 'drafts'
export const RETRO_SUBDIR = 'retros'
export const MAX_QUOTE_CHARS = 600
export const MAX_TURNS_KEPT = 40
const SLUG = /^[a-z0-9][a-z0-9._-]{0,79}$/

/** A filesystem-safe, deterministic id for one session. */
export function sessionSlug (sessionId) {
  const raw = String(sessionId ?? '')
  // strip leading dots and dashes as well as the interior runs: without this, "../../evil" produced the
  // "safe" slug "..-..-evil-...", which is still a directory named ".." to a human reader
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 60)
  const digest = createHash('sha256').update(raw).digest('hex').slice(0, 10)
  return `${cleaned || 'session'}-${digest}`
}

/** Refuse rather than repair: an escaping name must never be written. */
export function assertContained (root, target) {
  const base = path.resolve(root)
  const full = path.resolve(target)
  if (full !== base && !full.startsWith(base + path.sep)) {
    throw new Error(`refusing to touch a path outside ${base}: ${full}`)
  }
  return full
}

export function isSlug (value) {
  return SLUG.test(String(value))
}

function fence (text) {
  const body = String(text ?? '').slice(0, MAX_QUOTE_CHARS).replace(/\r?\n/g, ' ')
  // four backticks so a quote containing ``` cannot break out of its own fence
  return body ? '````text\n' + body + '\n````' : '````text\n(empty)\n````'
}

/**
 * Fold session events into a record. Recognised event types are counted; anything else is recorded by name and
 * never acted upon, because an unverified event type is not a contract.
 */
export function buildRecord (sessionId, events) {
  const turns = []
  const seenTypes = new Map()
  for (const event of events.slice(-MAX_TURNS_KEPT)) {
    seenTypes.set(event.type, (seenTypes.get(event.type) ?? 0) + 1)
    if (event.type === 'turn/end') turns.push({ at: event.at ?? null, reason: String(event.data?.reason ?? '') })
  }
  const assistant = events.filter(e => e.type === 'assistant/message').map(e => String(e.text ?? '')).filter(Boolean)
  return {
    sessionId: String(sessionId ?? ''),
    turns,
    turnCount: turns.length,
    eventTypes: Object.fromEntries([...seenTypes.entries()].sort()),
    lastAssistant: assistant.at(-1) ?? '',
    // what this session touched, from the events we were actually given: no inference, no guessing
    tools: events.filter(e => e.type === 'tool/call' || e.type === 'tool/end').length,
    errors: events.filter(e => typeof e.type === 'string' && e.type.includes('error')).length,
  }
}

/** The retro document. Sections are prompts for a human, not instructions to an agent. */
export function renderRetro (record, { at = new Date() } = {}) {
  return [
    `# Session retro - ${record.sessionId}`,
    '',
    `Captured ${at.toISOString()}. Generated mechanically from session events; nothing below was written by a model.`,
    '',
    `- turns: ${record.turnCount}`,
    `- tool-ish events: ${record.tools}`,
    `- error-shaped events: ${record.errors}`,
    `- event types seen: ${Object.entries(record.eventTypes).map(([k, v]) => `${k}(${v})`).join(', ') || 'none'}`,
    '',
    '## Last assistant text (truncated)',
    '',
    fence(record.lastAssistant),
    '',
    '## Questions for the operator',
    '',
    'Answer these by hand; they are the input to a skill draft, not a conclusion.',
    '',
    '1. What did the session claim to have verified, and which of those claims has a command behind it?',
    '2. What was asserted without measurement?',
    '3. Which single rule, if it had existed beforehand, would have prevented the most rework here?',
    '4. Does that rule duplicate an existing skill? (grep the skills directory before writing a new one)',
    '',
].join('\n') + '\n'
}

/** A candidate skill, deliberately incomplete: the body is a template the operator has to fill. */
export function renderDraft (record, { title = '', at = new Date() } = {}) {
  const slug = sessionSlug(record.sessionId)
  return [
    '---',
    `name: draft-${slug}`,
    `description: Candidate rule from the ${record.sessionId} session. NOT ACTIVE: review and rewrite before promoting.`,
    'whenToUse: Review-only. Do not rely on this skill until it has been edited and promoted by hand.',
    '---',
    '',
    `# Draft from ${record.sessionId}`,
    '',
    `Captured ${at.toISOString()}. This file lives in the draft area. The retro plugin never writes to the live`,
    'skills directory; promotion is a separate, explicit command.',
    '',
    '## Why this was drafted',
    '',
    title || '_The operator writes the reason. A draft with no reason is noise._',
    '',
    '## Evidence from the session',
    '',
    fence(record.lastAssistant),
    '',
    '## Rule (fill this in, then delete these instructions)',
    '',
    '- State one behaviour to change, not a virtue.',
    '- Give the command that would have caught it.',
    '- Say what you measured, in numbers that came from a run.',
    '',
    '## Do not promote if',
    '',
    '- it duplicates an existing skill: extend that one instead,',
    '- the evidence is a single unverified claim,',
    '- the "rule" is a preference rather than a failure mode.',
    '',
  ].join('\n') + '\n'
}

/** One record per session, never a second draft per session unless asked. */
export function writeArtifacts (root, record, { title = '', at = new Date(), allowExisting = false } = {}) {
  const slug = sessionSlug(record.sessionId)
  if (!isSlug(slug)) throw new Error(`refusing to write an unsafe slug: ${slug}`)
  const retroDir = assertContained(root, path.join(root, RETRO_SUBDIR))
  const draftRoot = assertContained(root, path.join(root, DRAFT_SUBDIR))
  mkdirSync(retroDir, { recursive: true })
  mkdirSync(draftRoot, { recursive: true })
  const retroPath = path.join(retroDir, `${slug}.md`)
  const draftPath = path.join(draftRoot, slug, 'SKILL.md')
  if (!allowExisting && existsSync(path.dirname(draftPath))) return { created: false, retroPath, draftPath }
  writeFileSync(retroPath, renderRetro(record, { at }), 'utf8')
  mkdirSync(path.dirname(draftPath), { recursive: true })
  writeFileSync(draftPath, renderDraft(record, { title, at }), 'utf8')
  return { created: true, retroPath, draftPath }
}

export function listDrafts (root) {
  const dir = path.join(root, DRAFT_SUBDIR)
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => {
      const file = path.join(dir, entry.name, 'SKILL.md')
      const bytes = existsSync(file) ? statSync(file).size : 0
      return { id: entry.name, file, bytes, valid: isSlug(entry.name) && bytes > 0 }
    })
    .sort((a, b) => a.id.localeCompare(b.id))
}

/**
 * Promotion is the only path into the live skills directory, and it is a human action: refuse overwrite,
 * require the draft to be edited first (the template marker must be gone), and keep a copy of what it
 * replaced when force is used.
 */
export function promoteDraft (root, skillsDir, id, { force = false, at = new Date() } = {}) {
  if (!isSlug(id)) throw new Error(`refusing to promote an unsafe id: ${id}`)
  const source = assertContained(path.join(root, DRAFT_SUBDIR), path.join(root, DRAFT_SUBDIR, id, 'SKILL.md'))
  if (!existsSync(source)) throw new Error(`no such draft: ${id}`)
  const text = readFileSync(source, 'utf8')
  if (text.includes('## Rule (fill this in')) throw new Error('the draft is still the untouched template; fill it in first')
  // the id is already a slug; running it through sessionSlug again would append a second hash and the
  // directory name would stop matching the frontmatter name
  const name = String(id).replace(/^draft-/, '')
  if (!isSlug(name)) throw new Error(`refusing to promote an unsafe name: ${name}`)
  const target = assertContained(skillsDir, path.join(skillsDir, name))
  if (existsSync(target) && !force) throw new Error(`${name} already exists in the live skills directory; pass --force to replace it`)
  if (existsSync(target)) {
    const backup = assertContained(root, path.join(root, 'replaced', `${name}-${at.toISOString().replace(/[:.]/g, '-')}`))
    mkdirSync(path.dirname(backup), { recursive: true })
    renameSync(target, backup)
  }
  mkdirSync(target, { recursive: true })
  writeFileSync(path.join(target, 'SKILL.md'), text.replace(`name: draft-${id}`, `name: ${name}`), 'utf8')
  rmSync(path.dirname(source), { recursive: true, force: true })
  return { promoted: name, target }
}

export function rejectDraft (root, id) {
  if (!isSlug(id)) throw new Error(`refusing to reject an unsafe id: ${id}`)
  const dir = assertContained(path.join(root, DRAFT_SUBDIR), path.join(root, DRAFT_SUBDIR, id))
  rmSync(dir, { recursive: true, force: true })
  return { rejected: id }
}
