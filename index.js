/**
 * session-retro: after each turn ends, capture a mechanical retro and a skill *draft* into a review area.
 *
 * Verified extension points only (the same ones the onebot-bridge plugin uses in this profile):
 * `ctx.on('session/event', (session, event) => ...)` with `event.type` values `assistant/message` and
 * `turn/end`. No other event type is relied upon; unknown ones are counted and ignored.
 *
 * What this plugin will not do:
 *   - write into the live skills directory. That is `promoteDraft`, called by a human through the CLI or the
 *     review route, and it refuses an untouched template.
 *   - invent a model-written summary. v0.1 is mechanical: it records what the session did and asks the four
 *     questions only an operator can answer. A generated rule nobody verified is how prompt pollution starts,
 *     and this user has already been burned by it once.
 *   - let a runaway path or a hostile session id write anywhere else. `sessionSlug` hashes the id, and every
 *     write goes through `assertContained`.
 */

import { timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { buildRecord, listDrafts, promoteDraft, rejectDraft, writeArtifacts } from './retro/core.mjs'

export const name = 'session-retro'
export const inject = []

const DEFAULT_ROOT = path.join(os.homedir(), '.dsh', 'retro')

/** Session state we keep, bounded: a long-lived Harness must not accumulate transcripts forever. */
const MAX_EVENTS_PER_SESSION = 60
const MAX_SESSIONS_TRACKED = 64

function readConfig (config = {}) {
  return {
    enabled: config.enabled !== false,
    root: String(config.root || '').trim() || DEFAULT_ROOT,
    includeAssistantText: config.includeAssistantText !== false,
    title: String(config.title || '').trim(),
    reviewPath: String(config.reviewPath || '/retro').trim() || '/retro',
    reviewTokenEnv: String(config.reviewTokenEnv || 'RETRO_REVIEW_TOKEN').trim(),
  }
}

/** Visible text from the compact AssistantStreamRecord list that assistant/message carries as data.stream. */
function assistantText (stream) {
  if (!Array.isArray(stream)) return ''
  let text = ''
  for (const record of stream) {
    if (record?.type === 'text-chunks' && Array.isArray(record.texts)) {
      for (const part of record.texts) if (typeof part === 'string') text += part
    } else if (record?.type === 'chunk' && record.chunk?.type === 'text-delta' && typeof record.chunk.text === 'string') {
      text += record.chunk.text
    }
  }
  return text
}

export async function activate (ctx, rowConfig) {
  const config = readConfig(rowConfig ?? ctx.config?.get?.('session-retro') ?? {})
  const log = {
    info: message => ctx.logger?.info?.(message),
    warn: message => ctx.logger?.warn?.(message),
    error: message => ctx.logger?.error?.(message),
    debug: message => ctx.logger?.debug?.(message),
  }
  if (!config.enabled) {
    log.info('session-retro: disabled by config; no events recorded')
    return { enabled: false }
  }
  try {
    mkdirSync(path.join(config.root, 'drafts'), { recursive: true })
    mkdirSync(path.join(config.root, 'retros'), { recursive: true })
  } catch (error) {
    log.error(`session-retro: cannot create ${config.root} (${error.message}); plugin inactive`)
    return { enabled: false }
  }
  log.info(`session-retro: capturing into ${config.root}; drafts stay there until promoted by hand`)

  const tracked = new Map()
  const announced = new Set()
  let failures = 0

  ctx.on('session/event', (session, event) => {
    const id = String(session?.id ?? '')
    if (!id) return
    let state = tracked.get(id)
    if (!state) {
      if (tracked.size >= MAX_SESSIONS_TRACKED) tracked.delete(tracked.keys().next().value)
      state = { events: [], wroteDraft: false }
      tracked.set(id, state)
    }
    const record = { type: String(event?.type ?? 'unknown'), at: Date.now() }
    if (config.includeAssistantText && event?.type === 'assistant/message') {
      // assistant/message carries the compact AssistantStreamRecord list as data.stream. Text deltas are
      // normally packed as text-chunks; a raw text-delta chunk is legal too. Read it synchronously so the
      // draft is written after the settled message, without competing with the bridge's own expansion.
      let text = ''
      try {
        text = assistantText(event?.data?.stream)
      } catch { /* an unexpected stream shape must never break a live session */ }
      record.text = text.slice(0, 4000)
      record.turn = event?.data?.turn ?? null
    }
    state.events.push(record)
    if (state.events.length > MAX_EVENTS_PER_SESSION) state.events.splice(0, state.events.length - MAX_EVENTS_PER_SESSION)
    if (!announced.has(record.type)) {
      announced.add(record.type)
      log.debug(`session-retro: observed event type "${record.type}"`)
    }
    if (record.type !== 'turn/end') return
    if (state.wroteDraft) return // one draft per session, so a 200-turn session does not spam the review queue
    try {
      const built = buildRecord(id, state.events)
      const result = writeArtifacts(config.root, built, { title: config.title })
      state.wroteDraft = true
      if (result.created) log.info(`session-retro: retro + draft for session ${id.slice(0, 12)} awaiting review in ${path.join(config.root, 'drafts')}`)
    } catch (error) {
      failures += 1
      // never throw out of a session event: a failing observer must not take the conversation down
      log.error(`session-retro: capture failed (${error.message}); ${failures} failure(s) this run`)
    }
  })

  // Optional read/review surface. Fail-closed: with no token in the environment the route answers 503.
  // ctx.get keeps the service optional, so a headless profile (no web server) still captures events.
  const webServer = typeof ctx.get === 'function' ? ctx.get('webServer') : ctx.webServer
  if (webServer?.register) {
    const token = String(process.env[config.reviewTokenEnv] ?? '')
    const handler = async (req, res) => {
      if (!token) {
        res.writeHead(503, { 'content-type': 'application/json' })
        return res.end(JSON.stringify({ error: `${config.reviewTokenEnv} is not set; the review route is inert` }))
      }
      const given = String(req.headers?.authorization ?? '').replace(/^Bearer\s+/i, '')
      const ok = given.length === token.length && timingSafeEqual(Buffer.from(given), Buffer.from(token))
      if (!ok) {
        res.writeHead(401, { 'content-type': 'application/json' })
        return res.end(JSON.stringify({ error: 'bad token' }))
      }
      if (req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'application/json' })
        return res.end(JSON.stringify({ root: config.root, drafts: listDrafts(config.root) }))
      }
      if (req.method === 'POST') {
        const chunks = []
        for await (const chunk of req) chunks.push(chunk)
        let body
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') } catch {
          res.writeHead(400, { 'content-type': 'application/json' })
          return res.end(JSON.stringify({ error: 'expected a JSON body' }))
        }
        const skillsDir = path.join(os.homedir(), '.dsh', 'skills')
        try {
          if (body.action === 'apply') {
            const result = promoteDraft(config.root, skillsDir, String(body.id ?? ''))
            log.warn(`session-retro: draft ${body.id} promoted into ${skillsDir} - it now changes future sessions`)
            res.writeHead(200, { 'content-type': 'application/json' })
            return res.end(JSON.stringify(result))
          }
          if (body.action === 'reject') {
            res.writeHead(200, { 'content-type': 'application/json' })
            return res.end(JSON.stringify(rejectDraft(config.root, String(body.id ?? ''))))
          }
        } catch (error) {
          res.writeHead(400, { 'content-type': 'application/json' })
          return res.end(JSON.stringify({ error: error.message }))
        }
      }
      res.writeHead(405, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: 'GET the list, POST {action:"apply"|"reject", id}' }))
    }
    ctx.effect(() => webServer.register({
      kind: 'exact',
      path: config.reviewPath,
      handler,
    }))
    log.info(`session-retro: review route ${config.reviewPath} registered (${token ? 'token set' : 'inert until ' + config.reviewTokenEnv + ' is set'})`)
  }

  return {
    enabled: true,
    root: config.root,
    stats: () => ({ sessions: tracked.size, failures, drafts: listDrafts(config.root).length }),
  }
}

/** Cordis 4 entry point: DSH mounts a module by its `apply(ctx, config)` export. Its return value
 *  is interpreted as an effect, so the handle `activate` returns for local tests is not passed back. */
export async function apply (ctx, config) {
  await activate(ctx, config)
}
