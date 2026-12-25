import type { GitState } from '@brewmate/contracts/changes'
import { git } from './changes'
import { t } from '@brewmate/shared/i18n'

const read = (cwd: string, ...args: string[]): Promise<string | undefined> =>
  git(cwd, args).then(
    (output) => output.trim() || undefined,
    () => undefined
  )

/** O que falta commitar e enviar a partir desta pasta. */
export async function gitState(cwd: string): Promise<GitState> {
  const [status, branch, remotes] = await Promise.all([
    git(cwd, ['status', '--porcelain', '--no-renames', '--untracked-files=all', '-z', '--', '.']),
    read(cwd, 'symbolic-ref', '--quiet', '--short', 'HEAD'),
    read(cwd, 'remote')
  ])
  const state: GitState = { uncommitted: status.split('\0').filter(Boolean).length, branch, ahead: 0 }
  const names = remotes?.split('\n') ?? []
  const remote = names.includes('origin') ? 'origin' : names[0]
  if (!branch || !remote || !(await read(cwd, 'rev-parse', '--verify', '--quiet', 'HEAD'))) return state

  // Sempre a branch de mesmo nome: uma worktree pode ter saído de `origin/main`.
  const target = `refs/remotes/${remote}/${branch}`
  const published = await read(cwd, 'rev-parse', '--verify', '--quiet', target)
  const range = published ? [`${target}..HEAD`] : ['HEAD', '--not', '--remotes']
  const main = await read(cwd, 'symbolic-ref', '--quiet', '--short', `refs/remotes/${remote}/HEAD`)
  state.remote = remote
  state.ahead = Number(await read(cwd, 'rev-list', '--count', ...range))
  state.canOpenPullRequest =
    published !== undefined &&
    `${remote}/${branch}` !== main &&
    !['main', 'master'].includes(branch) &&
    (await compareUrl(cwd, remote, branch)) !== undefined
  return state
}

/** Grava tudo o que mudou na pasta; o que estiver preparado fora dela fica de fora. */
export async function commit(cwd: string, message: string): Promise<void> {
  if (!message.trim()) throw new Error(t('Write the commit message.'))
  await run(cwd, ['add', '--all', '--', '.'])
  await run(cwd, ['commit', '--quiet', '-m', message.trim(), '--', '.'])
}

export async function push(cwd: string): Promise<void> {
  const { branch, remote } = await gitState(cwd)
  if (!branch || !remote) throw new Error(t('There is no remote repository to push to.'))
  await run(cwd, ['push', '--set-upstream', remote, `HEAD:refs/heads/${branch}`])
}

/** Página do GitHub que cria o pull request; `undefined` em outros serviços. */
export async function pullRequestUrl(cwd: string): Promise<string | undefined> {
  const { branch, remote } = await gitState(cwd)
  return branch && remote ? compareUrl(cwd, remote, branch) : undefined
}

async function compareUrl(cwd: string, remote: string, branch: string): Promise<string | undefined> {
  const url = await read(cwd, 'remote', 'get-url', remote)
  const match = /^(?:https:\/\/(?:[^@/]+@)?|ssh:\/\/git@|git@)github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(url ?? '')
  if (!match) return undefined
  const path = branch.split('/').map(encodeURIComponent).join('/')
  return `https://github.com/${match[1]}/${match[2]}/compare/${path}?expand=1`
}

async function run(cwd: string, args: string[]): Promise<void> {
  try {
    await git(cwd, args)
  } catch (error) {
    const { stderr, stdout, message } = error as Error & { stderr?: string; stdout?: string }
    throw new Error((stderr || stdout || message).trim().slice(0, 2000))
  }
}
