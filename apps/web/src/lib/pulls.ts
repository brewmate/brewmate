import { useCallback, useEffect, useRef, useState } from 'react'
import type { Pull } from '@brewmate/contracts/pulls'
import { errorMessage } from './format'
import { t, type Label } from '@brewmate/shared/i18n'

const STALE_MS = 60_000

export const pullKey = ({ repo, number }: Pull): string => `${repo}#${number}`

export type PullGroup = 'act' | 'asked' | 'ready' | 'waiting' | 'draft' | 'closed'

export const GROUPS: [PullGroup, Label][] = [
  ['act', 'Needs you'],
  ['asked', 'For you to review'],
  ['ready', 'Ready to merge'],
  ['waiting', 'Waiting'],
  ['draft', 'Drafts'],
  ['closed', 'Closed recently']
]

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`

/** O que impede este PR de entrar e depende de quem o abriu. */
export function blockers({ conflict, checks, review, unresolved, base }: Pull): string[] {
  return [
    ...(conflict ? [t('Conflict with {base}', { base })] : []),
    ...(checks === 'failing' ? [t('CI failed')] : []),
    ...(review === 'changes' ? [t('Changes requested')] : []),
    ...(unresolved > 0 ? [plural(unresolved, t('open comment'), t('open comments'))] : [])
  ]
}

export function groupOf(pull: Pull): PullGroup {
  if (pull.state !== 'open') return 'closed'
  if (pull.asked) return 'asked'
  if (pull.draft) return 'draft'
  if (blockers(pull).length > 0) return 'act'
  return pull.checks !== 'running' && pull.review !== 'required' ? 'ready' : 'waiting'
}

/** Por que o PR está no grupo em que está. */
export function reason(pull: Pull): string {
  if (pull.state === 'merged') return t('Merged into {base}', { base: pull.base })
  if (pull.state === 'closed') return t('Closed without merging')
  if (pull.asked) return t('By {author}', { author: pull.author })
  const blocking = blockers(pull)
  if (blocking.length > 0) return blocking.map((text, index) => (index ? text[0]!.toLowerCase() + text.slice(1) : text)).join(', ')
  if (pull.checks === 'running') return t('CI running')
  if (pull.review === 'required') return t('Needs a review')
  if (pull.review === 'approved') return t('Approved')
  return pull.checks === 'passing' ? t('CI passed, nothing pending') : t('Nothing pending')
}

export type PullsState = { pulls?: Pull[]; error?: string; loading: boolean; at: number; refresh: () => void }

/** Os PRs, lidos só com a tela aberta e relidos quando a janela volta. */
export function usePulls(active: boolean, projects: string[]): PullsState {
  const [state, setState] = useState<Omit<PullsState, 'refresh'>>({ loading: false, at: 0 })
  const latest = useRef(state)
  latest.current = state

  const refresh = useCallback(() => {
    if (latest.current.loading) return
    setState((current) => ({ ...current, loading: true }))
    window.ade.listPulls().then(
      (pulls) => setState({ pulls, loading: false, at: Date.now() }),
      // A lista anterior continua na tela.
      (error) => setState((current) => ({ ...current, error: errorMessage(error), loading: false, at: Date.now() }))
    )
  }, [])

  useEffect(() => {
    if (!active) return
    const update = () => Date.now() - latest.current.at > STALE_MS && refresh()
    update()
    window.addEventListener('focus', update)
    return () => window.removeEventListener('focus', update)
  }, [active, refresh])

  // Um projeto novo pode ser a cópia local de algum PR.
  const count = useRef(projects.length)
  useEffect(() => {
    if (count.current !== projects.length && active) refresh()
    count.current = projects.length
  }, [projects.length, active, refresh])

  return { ...state, refresh }
}
