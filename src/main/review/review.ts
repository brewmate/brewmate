// Os textos de uma revisão: o pedido a quem revisa e a volta a quem escreveu.
import { isAbsolute, relative } from 'node:path'
import type { Changes } from '@brewmate/contracts/changes'
import { editedFiles } from '@brewmate/shared/edits'
import { PROVIDER_NAME, type ChatItem, type Provider } from '@brewmate/contracts/types'
import { findCodex } from '../provider/codex/find-codex'
import { agentEnv } from '../process/env'
import { t } from '@brewmate/shared/i18n'

const MAX_REQUEST_CHARS = 6000
const MAX_FILES = 60

/** O outro agente; sem o Codex instalado, um novo do mesmo tipo, que não viu a thread. */
export function reviewerFor(author: Provider): Provider {
  if (author === 'codex' || author === 'grok') return 'claude'
  return findCodex(agentEnv()) ? 'codex' : author
}

type Work = {
  dir: string
  /** Numa worktree, tudo o que mudou é desta thread. */
  isolated: boolean
  changes: Changes
  items: ChatItem[]
}

const list = (paths: string[]): string => {
  const shown = paths.slice(0, MAX_FILES).map((path) => `- ${path}`)
  if (paths.length > MAX_FILES) shown.push(t('- and {count} more', { count: paths.length - MAX_FILES }))
  return shown.join('\n')
}

/** Só o que a pessoa pediu: a explicação de quem escreveu puxaria a revisão para o lado dela. */
function requests(items: ChatItem[]): string {
  const text = items.flatMap((item) => (item.kind === 'user' && item.text ? [item.text] : [])).join('\n\n')
  if (text.length <= MAX_REQUEST_CHARS) return text
  // O começo diz o objetivo e o fim, os últimos ajustes.
  const half = MAX_REQUEST_CHARS / 2
  return `${text.slice(0, half)}\n[…]\n${text.slice(-half)}`
}

/** O pedido de revisão; `null` quando não há nada para revisar. */
export function reviewRequest({ dir, isolated, changes, items }: Work): string | null {
  const files = changes.state === 'ok' ? changes.files : []
  const edited = editedFiles(items).map((path) => (isAbsolute(path) ? relative(dir, path) : path))
  if (files.length === 0 && edited.length === 0) return null

  const where: string[] = []
  if (files.length > 0) {
    where.push(t('Files that changed (the diff is attached):\n{files}', { files: list(files.map(({ path }) => path)) }))
  }
  if (!isolated && edited.length > 0) {
    where.push(t('Files the agent edited:\n{files}', { files: list(edited) }))
    if (files.length > 0) where.push(t('Other changes in the folder may not belong to this task.'))
  }

  return [
    t('Review the work another agent did in this folder. Only read: do not change any file.'),
    t('What it was asked to do:\n<request>\n{requests}\n</request>', { requests: requests(items) }),
    ...where,
    t('Look for what really breaks: errors, missed cases, security flaws, and what was asked and not done. Confirm each point in the code before mentioning it. Leave out taste and style.'),
    t('To read more, use the read and search tools or one simple command at a time: compound commands stop to wait for approval.'),
    t('Answer in English. The first line is the verdict: "Good to go" or "Needs changes", with the reason in a few words. Then, from most to least serious, each problem with file:line, what happens and how to fix it. If you find nothing, say only that.')
  ].join('\n\n')
}

/** A revisão, entregue a quem fez o trabalho. */
export function reviewFeedback(reviewer: Provider, review: string): string {
  return [
    t('Another agent ({agent}) reviewed your work. Check each point in the code before changing anything: fix what is right and say what you disagree with, and why.', { agent: PROVIDER_NAME[reviewer] }),
    `<revisao>\n${review}\n</revisao>`
  ].join('\n\n')
}
