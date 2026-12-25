import { execFile } from 'node:child_process'
import { lstat, readFile, readlink } from 'node:fs/promises'
import { join } from 'node:path'
import type { Changes, DiffLine, FileChange, FileDiff, FileStatus } from '@brewmate/contracts/changes'
import { agentEnv } from '../process/env'
import { t } from '@brewmate/shared/i18n'

const MAX_FILES = 500
const MAX_UNTRACKED_BYTES = 1_000_000
const MAX_PATCH_BYTES = 4_000_000
const MAX_LIST_BYTES = 32_000_000
const MAX_DIFF_LINES = 2000
const MAX_LINE_CHARS = 2000

// Só comandos de leitura "plumbing": `git diff` reescreve o índice mesmo sem travas opcionais.
const DIFF = ['diff-index', '--no-ext-diff', '--no-textconv', '--no-color', '--relative', '-M']

export function git(cwd: string, args: string[], maxBuffer = MAX_LIST_BYTES): Promise<string> {
  const env = agentEnv()
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_EXTERNAL_DIFF', 'GIT_DIFF_OPTS']) {
    delete env[key]
  }
  Object.assign(env, { GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' })
  // Sem isso, um envio sem credencial ficaria esperando uma senha no terminal.
  env.GIT_TERMINAL_PROMPT = '0'
  // `core.fsmonitor` pode apontar para um programa qualquer; ler não deve executar nada.
  const options = ['--no-pager', '--literal-pathspecs', '-c', 'core.fsmonitor=false', '-c', 'core.quotePath=false']
  return new Promise((resolve, reject) => {
    const child = execFile(
      'git',
      [...options, ...args],
      { cwd, env, maxBuffer, encoding: 'utf8' },
      (error, stdout, stderr) => {
        if (!error) return resolve(stdout)
        reject(Object.assign(error, { stderr, stdout }))
      }
    )
    child.stdin?.end()
  })
}

/** O commit de comparação; num repositório sem commits, a árvore vazia. */
async function resolveBase(cwd: string, base: string): Promise<string> {
  try {
    return (await git(cwd, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${base}^{commit}`])).trim()
  } catch {
    if (base !== 'HEAD') throw new Error(t('Starting commit not found: {base}', { base }))
    return (await git(cwd, ['hash-object', '-t', 'tree', '--stdin'])).trim()
  }
}

type Entry = { path: string; oldPath?: string; status: FileStatus; note?: string }
type Counts = { additions?: number; deletions?: number; binary: boolean }
type Listing = { tree: string; entries: Entry[]; counts: Map<string, Counts> }

const STATUS: Record<string, FileStatus> = { A: 'added', D: 'deleted', R: 'renamed', C: 'added' }

async function list(cwd: string, base: string): Promise<Listing> {
  const tree = await resolveBase(cwd, base)
  const [names, numbers, others] = await Promise.all([
    git(cwd, [...DIFF, '--name-status', '-z', tree, '--']),
    git(cwd, [...DIFF, '--numstat', '-z', tree, '--']),
    git(cwd, ['ls-files', '--others', '--exclude-standard', '-z'])
  ])

  const counts = new Map<string, Counts>()
  const numbered = numbers.split('\0')
  for (let i = 0; i < numbered.length; i++) {
    const match = /^(-|\d+)\t(-|\d+)\t([\s\S]*)$/.exec(numbered[i]!)
    if (!match) continue
    const [, added, removed, name] = match
    // Numa renomeação o nome vem vazio, seguido do antigo e do novo.
    const path = name || numbered[(i += 2)]!
    counts.set(
      path,
      added === '-'
        ? { binary: true }
        : { additions: Number(added), deletions: Number(removed), binary: false }
    )
  }

  const entries = new Map<string, Entry>()
  const named = names.split('\0')
  for (let i = 0; i + 1 < named.length; ) {
    const code = named[i++]![0]!
    const oldPath = code === 'R' || code === 'C' ? named[i++]! : undefined
    const path = named[i++]!
    // Só o carimbo de data mudou: aparece no nome, mas não no `numstat`.
    if (!counts.has(path)) continue
    entries.set(path, {
      path,
      oldPath: code === 'R' ? oldPath : undefined,
      status: STATUS[code] ?? 'modified'
    })
  }

  for (const path of others.split('\0')) {
    if (!path) continue
    const tracked = entries.get(path)
    if (tracked) tracked.note = t('Removed from the Git index, but still in the folder.')
    else entries.set(path, { path, status: 'untracked' })
  }

  const sorted = [...entries.values()].sort((a, b) => a.path.localeCompare(b.path))
  return { tree, entries: sorted, counts }
}

/** Vários diffs abertos pedem a mesma lista ao mesmo tempo: a leitura em andamento serve a todos. */
const listing = new Map<string, Promise<Listing>>()

function sharedList(cwd: string, base: string): Promise<Listing> {
  const key = `${base}\0${cwd}`
  let current = listing.get(key)
  if (!current) {
    current = list(cwd, base).finally(() => listing.delete(key))
    listing.set(key, current)
  }
  return current
}

type Content = { text: string } | { binary: true } | { note: string }

/** Lê um arquivo novo sem seguir links nem travar em pipes. */
async function readUntracked(cwd: string, path: string): Promise<Content> {
  if (path.endsWith('/')) return { note: t('Another repository inside this folder.') }
  try {
    const file = join(cwd, path)
    const stats = await lstat(file)
    if (stats.isSymbolicLink()) return { text: await readlink(file) }
    if (!stats.isFile()) return { note: t('Not a regular file.') }
    if (stats.size > MAX_UNTRACKED_BYTES) return { note: t('File too large to show.') }
    const data = await readFile(file)
    return data.subarray(0, 8000).includes(0) ? { binary: true } : { text: data.toString('utf8') }
  } catch {
    return { note: t('Could not read the file.') }
  }
}

function textLines(text: string): string[] {
  const lines = text.split('\n')
  if (lines.at(-1) === '') lines.pop()
  return lines
}

async function untrackedChange(cwd: string, entry: Entry): Promise<FileChange> {
  const content = await readUntracked(cwd, entry.path)
  if ('text' in content) {
    return { ...entry, binary: false, additions: textLines(content.text).length, deletions: 0 }
  }
  return 'binary' in content
    ? { ...entry, binary: true }
    : { ...entry, binary: false, note: content.note }
}

async function isRepository(cwd: string): Promise<boolean> {
  try {
    return (await git(cwd, ['rev-parse', '--is-inside-work-tree'])).trim() === 'true'
  } catch (error) {
    if (String((error as { stderr?: string }).stderr).includes('not a git repository')) return false
    throw error
  }
}

function failure(error: unknown): string {
  const { code, stderr, message } = error as { code?: string; stderr?: string; message: string }
  if (code === 'ENOENT') return t('Could not run Git (or the folder no longer exists).')
  return stderr?.trim().split('\n')[0] || message
}

/**
 * Tudo o que difere de `base` na pasta: commits desde então, staged, unstaged e não rastreados.
 * Limita-se a `cwd`, mesmo quando ela é uma subpasta do repositório.
 */
export async function getChanges(cwd: string, base = 'HEAD'): Promise<Changes> {
  try {
    if (!(await isRepository(cwd))) return { state: 'not-repo' }
    const { entries, counts } = await list(cwd, base)
    const files: FileChange[] = []
    // Um de cada vez para não abrir centenas de arquivos juntos.
    for (const entry of entries.slice(0, MAX_FILES)) {
      files.push(
        entry.status === 'untracked'
          ? await untrackedChange(cwd, entry)
          : { ...entry, ...(counts.get(entry.path) ?? { binary: false }) }
      )
    }
    return {
      state: 'ok',
      files,
      additions: files.reduce((sum, file) => sum + (file.additions ?? 0), 0),
      deletions: files.reduce((sum, file) => sum + (file.deletions ?? 0), 0),
      omitted: entries.length - files.length,
      sinceHead: base === 'HEAD'
    }
  } catch (error) {
    return { state: 'error', message: failure(error) }
  }
}

/** As mudanças em texto, para um agente ler; acima de `limit` caracteres, corta e avisa. */
export async function getPatch(cwd: string, files: FileChange[], base = 'HEAD', limit = 80_000): Promise<string> {
  const tree = await resolveBase(cwd, base)
  const parts = [await git(cwd, [...DIFF, '-p', '-U5', tree, '--', '.'])]
  let size = parts[0]!.length
  for (const file of files) {
    if (file.status !== 'untracked') continue
    if (size > limit) break
    const content = await readUntracked(cwd, file.path)
    const body = 'text' in content ? content.text : 'note' in content ? content.note : t('Binary file.')
    parts.push(t('New file: {path}\n{body}', { path: file.path, body }))
    size += body.length
  }
  const patch = parts.filter(Boolean).join('\n')
  return patch.length > limit ? t('{patch}\n[cut here: read the rest in the files]', { patch: patch.slice(0, limit) }) : patch
}

function parsePatch(patch: string): FileDiff {
  const hunks: FileDiff['hunks'] = []
  let lines: DiffLine[] | null = null
  let oldLine = 0
  let newLine = 0
  let total = 0
  for (const raw of textLines(patch)) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw)
    if (header) {
      oldLine = Number(header[1])
      newLine = Number(header[2])
      lines = []
      hunks.push({ header: raw.slice(0, 200), lines })
      continue
    }
    if (raw.startsWith('diff --git ')) lines = null
    if (!lines) continue
    if (++total > MAX_DIFF_LINES) {
      return { hunks, note: t('Diff cut: only the first {max} lines.', { max: MAX_DIFF_LINES }) }
    }
    const text = raw.length > MAX_LINE_CHARS ? `${raw.slice(1, MAX_LINE_CHARS)}…` : raw.slice(1)
    if (raw[0] === '+') lines.push({ type: 'add', new: newLine++, text })
    else if (raw[0] === '-') lines.push({ type: 'del', old: oldLine++, text })
    else if (raw[0] === ' ') lines.push({ type: 'context', old: oldLine++, new: newLine++, text })
    else lines.push({ type: 'meta', text: t('No newline at end of file') })
  }
  return { hunks }
}

/** O diff de um arquivo. `path` só vale se estiver na lista de mudanças. */
export async function getFileDiff(cwd: string, path: string, base = 'HEAD'): Promise<FileDiff> {
  try {
    const { tree, entries, counts } = await sharedList(cwd, base)
    const entry = entries.find((candidate) => candidate.path === path)
    if (!entry) return { hunks: [], note: t('This file has no changes anymore.') }

    if (entry.status === 'untracked') {
      const content = await readUntracked(cwd, entry.path)
      if ('note' in content) return { hunks: [], note: content.note }
      if ('binary' in content) return { hunks: [], note: t('Binary file.') }
      const lines = textLines(content.text)
      if (lines.length === 0) return { hunks: [], note: t('Empty file.') }
      return parsePatch(`@@ -0,0 +1,${lines.length} @@\n+${lines.join('\n+')}\n`)
    }

    if (counts.get(path)?.binary) return { hunks: [], note: t('Binary file.') }
    const paths = entry.oldPath ? [entry.oldPath, entry.path] : [entry.path]
    const diff = parsePatch(await git(cwd, [...DIFF, '-p', '-U3', tree, '--', ...paths], MAX_PATCH_BYTES))
    if (diff.hunks.length === 0) diff.note ??= t('No changes in the content (only name or permissions).')
    return { ...diff, note: entry.note ?? diff.note }
  } catch (error) {
    const tooBig = (error as { code?: string }).code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
    return { hunks: [], note: tooBig ? t('Diff too large to show.') : failure(error) }
  }
}
