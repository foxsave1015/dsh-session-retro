#!/usr/bin/env node
// Review CLI for session-retro drafts: list, show, apply, reject.
//
//   node scripts/retro.mjs list
//   node scripts/retro.mjs show <id>
//   node scripts/retro.mjs apply <id> [--force]     # the only path into the live skills directory
//   node scripts/retro.mjs reject <id>
//
// Kept separate from the plugin on purpose: the plugin only ever writes drafts. Promotion is a command a
// person types, with the target printed first.
import os from 'node:os'
import path from 'node:path'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

import { listDrafts, promoteDraft, rejectDraft } from '../retro/core.mjs'

const ROOT_DEFAULT = path.join(os.homedir(), '.dsh', 'retro')
const SKILLS_DEFAULT = path.join(os.homedir(), '.dsh', 'skills')

export function parseArgs (argv) {
  const out = { command: argv[0] ?? 'list', id: '', root: ROOT_DEFAULT, skills: SKILLS_DEFAULT, force: false }
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--root') out.root = argv[++i] ?? out.root
    else if (arg === '--skills') out.skills = argv[++i] ?? out.skills
    else if (arg === '--force') out.force = true
    else if (!out.id) out.id = arg
    else { throw new Error(`unexpected argument: ${arg}`) }
  }
  return out
}

function main () {
  let options
  try {
    options = parseArgs(process.argv.slice(2))
  } catch (error) {
    console.error(String(error.message))
    return 2
  }
  const drafts = listDrafts(options.root)
  switch (options.command) {
    case 'list': {
      if (!drafts.length) { console.log(`no drafts under ${options.root}`); return 0 }
      for (const draft of drafts) console.log(`  ${draft.valid ? 'ready ' : 'invalid'} ${draft.id}  ${draft.bytes}B`)
      console.log(`\n${drafts.length} draft(s). apply/reject are in the usage header.`)
      return 0
    }
    case 'show': {
      const found = drafts.find(d => d.id === options.id)
      if (!found) { console.error(`no such draft: ${options.id}`); return 2 }
      console.log(readFileSync(found.file, 'utf8'))
      return 0
    }
    case 'apply': {
      try {
        const result = promoteDraft(options.root, options.skills, options.id, { force: options.force })
        console.log(`promoted ${options.id} -> ${result.target}`)
        console.log('this changes what future sessions are told. restart Harness to pick it up.')
        return 0
      } catch (error) {
        console.error(`refused: ${error.message}`)
        return 1
      }
    }
    case 'reject': {
      try {
        console.log(`rejected ${rejectDraft(options.root, options.id).rejected}`)
        return 0
      } catch (error) {
        console.error(`refused: ${error.message}`)
        return 1
      }
    }
    default:
      console.error('usage: retro list | show <id> | apply <id> [--force] | reject <id> [--root DIR] [--skills DIR]')
      return 2
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exit(main())
}
