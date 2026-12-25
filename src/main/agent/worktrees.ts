// Worktree própria por thread: cada uma trabalha numa cópia e numa branch só dela.
// O Git roda sempre com lista de argumentos, sem shell. Não importa `electron`.
import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import type { Isolation } from '../../shared/types'
import { agentEnv } from './env'

const MAX_OUTPUT_BYTES = 64 * 1024 * 1024
const MAX_LISTED = 8

export type CreatedWorktree = { path: string; branch: string; base: string; subdir: string; existing?: true }

/** Uma branch escolhida pela pessoa: `create` cria, senão ela já existe. */
export type ChosenBranch = { name: string; create: boolean }

/** O que existe numa worktree e não pode sumir sem a pessoa saber. */
export type WorktreeReport = {
  /** A pasta já não está no disco. */
  missing: boolean
  registered: boolean
  /** Alterações não commitadas e arquivos novos. */
  changes: string[]
  /** Arquivos ignorados pelo Git, apagados junto com a pasta. */
  ignored: string[]
  /** Commits que só a branch da thread tem. */
  commits: string[]
  /** Commits feitos com o HEAD destacado, fora de qualquer branch. */
  detached: string[]
  detachedHead?: string
  submodules: string[]
  /** Rebase, merge etc. pela metade. */
  operation?: string
}

class GitError extends Error {
  constructor(
    message: string,
    readonly code: unknown
  ) {
    super(message)
  }
}

function git(dir: string, ...args: string[]): Promise<string> {
  const env = agentEnv()
  // Herdadas, fariam o Git mexer em outro repositório.
  delete env.GIT_DIR
  delete env.GIT_WORK_TREE
  delete env.GIT_INDEX_FILE
  delete env.GIT_COMMON_DIR
  env.GIT_TERMINAL_PROMPT = '0'
  return new Promise((done, fail) => {
    execFile(
      'git',
      ['-C', dir, '-c', 'core.quotePath=false', ...args],
      { env, maxBuffer: MAX_OUTPUT_BYTES },
      (error, stdout, stderr) => {
        if (!error) return done(stdout)
        const detail =
          error.code === 'ENOENT'
            ? 'O Git não foi encontrado neste computador.'
            : stderr.replace(/^Preparing worktree .*\n/m, '').trim()
        fail(new GitError(`Falha no Git (${args.slice(0, 2).join(' ')}): ${detail || error.message}`, error.code))
      }
    )
  })
}

const lines = (output: string): string[] => output.split('\n').filter(Boolean)

async function refExists(dir: string, ref: string): Promise<boolean> {
  try {
    await git(dir, 'rev-parse', '--verify', '--quiet', ref)
    return true
  } catch (error) {
    if (error instanceof GitError && error.code === 1) return false
    throw error
  }
}

type Repo = { root: string; prefix: string; head: string }

async function findRepo(project: string): Promise<Repo | { reason: string }> {
  let root: string
  let prefix: string
  try {
    ;[root = '', prefix = ''] = (
      await git(project, 'rev-parse', '--show-toplevel', '--show-prefix')
    ).split('\n')
  } catch (error) {
    const message = (error as Error).message
    if (/not a git repository|must be run in a work tree/i.test(message)) {
      return { reason: 'Esta pasta não é um repositório Git.' }
    }
    return { reason: message }
  }
  let head: string
  try {
    head = (await git(root, 'rev-parse', '--verify', '--quiet', 'HEAD^{commit}')).trim()
  } catch {
    return { reason: 'O repositório ainda não tem nenhum commit.' }
  }
  if (prefix && !(await refExists(root, `${head}:${prefix.replace(/\/$/, '')}`))) {
    return { reason: 'Esta subpasta ainda não está em nenhum commit.' }
  }
  return { root, prefix, head }
}

export async function isolation(project: string): Promise<Isolation> {
  const repo = await findRepo(project)
  if ('reason' in repo) return { available: false, reason: repo.reason }
  const options = ['--porcelain=v1', '-z', '--untracked-files=all']
  const [status, refs] = await Promise.all([
    git(repo.root, '--no-optional-locks', 'status', ...options),
    git(repo.root, 'for-each-ref', '--sort=-committerdate', '--format=%(refname)%09%(worktreepath)', 'refs/heads')
  ])
  const branch = currentBranch(repo.root)
  const branches = lines(refs)
    .map((line) => line.split('\t'))
    .map(([ref = '', path = '']) => ({ name: ref.replace('refs/heads/', ''), inUse: path !== '' }))
    .filter(({ name }) => name !== branch)
  return { available: true, changes: statusEntries(status).length, ...(branch && { branch }), branches }
}

/** Confere o nome escolhido e devolve de que commit a worktree parte. */
async function checkBranch(repo: Repo, { name, create }: ChosenBranch): Promise<string> {
  const ref = `refs/heads/${name}`
  try {
    // O traço na frente faria o Git ler o nome como opção.
    if (name.startsWith('-')) throw new Error()
    await git(repo.root, 'check-ref-format', ref)
  } catch {
    throw new Error(`"${name}" não serve como nome de branch.`)
  }
  const exists = await refExists(repo.root, ref)
  if (create && exists) throw new Error(`A branch ${name} já existe.`)
  if (!create && !exists) throw new Error(`A branch ${name} não existe mais.`)
  return create ? repo.head : (await git(repo.root, 'rev-parse', '--verify', `${ref}^{commit}`)).trim()
}

function statusEntries(output: string): string[] {
  const parts = output.split('\0').filter(Boolean)
  const entries: string[] = []
  for (let index = 0; index < parts.length; index++) {
    const entry = parts[index]!
    entries.push(entry)
    // Renomeações e cópias trazem o caminho antigo logo depois.
    if (/^.?[RC]/.test(entry.slice(0, 2))) index++
  }
  return entries
}

function slug(title: string): string {
  const text = title
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40)
    .replace(/^-+|-+$/g, '')
  return text || 'thread'
}

/** Cria a worktree a partir do HEAD atual do projeto ou de uma branch existente. Se falhar, não sobra nada. */
export async function createWorktree(
  project: string,
  dir: string,
  title: string,
  chosen?: ChosenBranch
): Promise<CreatedWorktree> {
  const repo = await findRepo(project)
  if ('reason' in repo) throw new Error(`Não dá para criar a worktree. ${repo.reason}`)
  const id = randomBytes(4).toString('hex')
  const path = join(dir, id)
  const branch = chosen?.name ?? `brewmate/${slug(title)}-${id}`
  const base = await checkBranch(repo, chosen ?? { name: branch, create: true })
  const existing = chosen?.create === false
  await mkdir(dir, { recursive: true })
  if (existsSync(path)) {
    throw new Error('Já existe uma worktree com este nome. Tente de novo.')
  }
  const subdir = repo.prefix.replace(/\/$/, '')
  const created: CreatedWorktree = { path, branch, base, subdir, ...(existing && { existing }) }
  try {
    await git(repo.root, 'worktree', 'add', ...(existing ? [path, branch] : ['-b', branch, path, base]))
    if (!existsSync(join(path, created.subdir))) {
      throw new Error('A subpasta do projeto não apareceu na worktree.')
    }
  } catch (error) {
    await discardWorktree(project, created)
    throw new Error(`Não foi possível criar a worktree. ${(error as Error).message}`)
  }
  return created
}

/** Desfaz uma worktree recém-criada, em que ninguém trabalhou. */
export async function discardWorktree(project: string, created: CreatedWorktree): Promise<void> {
  const attempt = (work: Promise<unknown>) =>
    work.catch((error) => console.error('Limpeza da worktree', error))
  if (existsSync(created.path)) {
    await git(project, 'worktree', 'remove', '--force', created.path).catch(() => {})
    await attempt(rm(created.path, { recursive: true, force: true }))
  }
  if (created.existing) return
  const ref = `refs/heads/${created.branch}`
  if (await refExists(project, ref).catch(() => false)) {
    // Só apaga se ainda aponta para o ponto de partida.
    await attempt(git(project, 'update-ref', '-d', ref, created.base))
  }
}

/** Entrada da worktree no registro do repositório, mesmo que a pasta tenha sumido. */
async function registration(project: string, path: string) {
  const real = existsSync(path)
    ? realpathSync(path)
    : existsSync(dirname(path))
      ? join(realpathSync(dirname(path)), basename(path))
      : path
  const output = await git(project, 'worktree', 'list', '--porcelain')
  const block = output.split('\n\n').find((entry) => {
    const first = entry.split('\n')[0]
    return first === `worktree ${real}` || first === `worktree ${path}`
  })
  if (!block) return null
  return {
    head: /^HEAD (\w+)$/m.exec(block)?.[1],
    detached: /^detached$/m.test(block)
  }
}

const OPERATIONS = [
  ['rebase-merge', 'rebase'],
  ['rebase-apply', 'rebase'],
  ['MERGE_HEAD', 'merge'],
  ['CHERRY_PICK_HEAD', 'cherry-pick'],
  ['REVERT_HEAD', 'revert'],
  ['BISECT_LOG', 'bisect']
] as const

export async function inspectWorktree(
  project: string,
  worktree: { path: string; branch: string }
): Promise<WorktreeReport> {
  const { path, branch } = worktree
  const linked = existsSync(join(path, '.git'))
  if (!linked && existsSync(path) && readdirSync(path).length > 0) {
    throw new Error(`A pasta ${path} perdeu o vínculo com o Git. Confira o conteúdo e apague à mão.`)
  }
  const entry = await registration(project, path)
  const report: WorktreeReport = {
    missing: !existsSync(path),
    registered: entry !== null,
    changes: [],
    ignored: [],
    commits: [],
    detached: [],
    submodules: []
  }
  if (linked) {
    const status = ['--no-optional-locks', 'status', '--porcelain=v1', '-z', '--ignore-submodules=none']
    report.changes = statusEntries(await git(path, ...status, '--untracked-files=all'))
    report.ignored = statusEntries(await git(path, ...status, '--ignored', '--untracked-files=normal'))
      .filter((line) => line.startsWith('!! '))
      .map((line) => line.slice(3))
    report.submodules = lines(await git(path, 'submodule', 'status'))
      .filter((line) => !line.startsWith('-'))
      .map((line) => line.slice(1).split(' ')[1] ?? line)
    for (const [file, name] of OPERATIONS) {
      const location = (await git(path, 'rev-parse', '--git-path', file)).trim()
      if (existsSync(resolve(path, location))) report.operation = name
    }
  }
  const elsewhere = ['--branches', '--remotes', '--tags']
  if (await refExists(project, `refs/heads/${branch}`)) {
    report.commits = lines(
      await git(project, 'log', '--format=%h %s', `refs/heads/${branch}`, '--not', `--exclude=${branch}`, ...elsewhere)
    )
  }
  if (entry?.detached && entry.head) {
    report.detached = lines(
      await git(project, 'log', '--format=%h %s', entry.head, '--not', ...elsewhere)
    )
    report.detachedHead = entry.head
  }
  return report
}

function list(items: string[]): string {
  const shown = items.slice(0, MAX_LISTED).map((item) => `  ${item}`)
  if (items.length > MAX_LISTED) shown.push(`  … e mais ${items.length - MAX_LISTED}`)
  return shown.join('\n')
}

const count = (items: unknown[], one: string, many: string) =>
  `${items.length} ${items.length === 1 ? one : many}`

/** Texto da confirmação; `null` quando não há nada a perder nem a avisar. */
export function describeReport(report: WorktreeReport, branch: string): string | null {
  const parts: string[] = []
  if (report.changes.length) {
    parts.push(
      `${count(report.changes, 'arquivo com alteração não commitada, que será perdido', 'arquivos com alterações não commitadas, que serão perdidos')} para sempre:\n${list(report.changes)}`
    )
  }
  if (report.ignored.length) {
    parts.push(
      `${count(report.ignored, 'item ignorado pelo Git, que também será apagado', 'itens ignorados pelo Git, que também serão apagados')}:\n${list(report.ignored)}`
    )
  }
  if (report.submodules.length) {
    parts.push(
      `Submódulos inicializados (commits feitos só dentro deles serão perdidos):\n${list(report.submodules)}`
    )
  }
  if (report.operation) parts.push(`Há um ${report.operation} pela metade, que será descartado.`)
  if (report.commits.length) {
    parts.push(
      `${count(report.commits, 'commit que só existe', 'commits que só existem')} na branch ${branch}, que será mantida:\n${list(report.commits)}`
    )
  }
  if (report.detached.length) {
    parts.push(
      `${count(report.detached, 'commit fora', 'commits fora')} de qualquer branch (será criada uma branch para guardar):\n${list(report.detached)}`
    )
  }
  return parts.join('\n\n') || null
}

/** Remove a pasta e devolve as branches que ficaram guardando commits. */
export async function removeWorktree(
  project: string,
  worktree: { path: string; branch: string; existing?: true },
  report: WorktreeReport
): Promise<string[]> {
  const { path, branch, existing } = worktree
  const kept: string[] = []
  if (report.detached.length && report.detachedHead) {
    const rescue = `brewmate/recuperado-${basename(path)}-${report.detachedHead.slice(0, 7)}`
    if (!(await refExists(project, `refs/heads/${rescue}`))) {
      await git(project, 'branch', rescue, report.detachedHead)
    }
    kept.push(rescue)
  }
  if (report.registered) {
    // Sem `--force`, o próprio Git recusa se algo tiver mudado desde a inspeção.
    const force =
      report.missing || report.changes.length || report.submodules.length || report.operation
    await git(project, 'worktree', 'remove', ...(force ? ['--force'] : []), path)
  }
  if (await refExists(project, `refs/heads/${branch}`)) {
    if (existing || report.commits.length) kept.unshift(branch)
    // Falha se a pessoa abriu a branch em outro lugar; nesse caso ela fica.
    else await git(project, 'branch', '-D', branch).catch(() => kept.unshift(branch))
  }
  return kept
}

/** Branch em uso numa pasta: ela pode ser subpasta do repositório e `.git` pode ser um arquivo. */
export function currentBranch(folder: string): string | undefined {
  for (let dir = folder; ; dir = dirname(dir)) {
    const dotGit = join(dir, '.git')
    try {
      const gitDir = statSync(dotGit).isDirectory()
        ? dotGit
        : resolve(dir, /^gitdir: (.+)$/m.exec(readFileSync(dotGit, 'utf8'))?.[1] ?? '')
      return /^ref: refs\/heads\/(.+)$/m.exec(readFileSync(join(gitDir, 'HEAD'), 'utf8'))?.[1]
    } catch {
      if (dirname(dir) === dir) return undefined
    }
  }
}
