import { useCallback, useEffect, useRef, useState } from 'react'
import type { Pull } from '../../shared/pulls'
import { errorMessage } from './format'

const STALE_MS = 60_000

export const pullKey = ({ repo, number }: Pull): string => `${repo}#${number}`

export type PullGroup = 'act' | 'asked' | 'ready' | 'waiting' | 'draft' | 'closed'

export const GROUPS: [PullGroup, string][] = [
  ['act', 'Precisa de você'],
  ['asked', 'Para você revisar'],
  ['ready', 'Pode entrar'],
  ['waiting', 'Esperando'],
  ['draft', 'Rascunhos'],
  ['closed', 'Fechados há pouco']
]

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`

/** O que impede este PR de entrar e depende de quem o abriu. */
export function blockers({ conflict, checks, review, unresolved, base }: Pull): string[] {
  return [
    ...(conflict ? [`Conflito com ${base}`] : []),
    ...(checks === 'failing' ? ['CI falhou'] : []),
    ...(review === 'changes' ? ['Mudanças pedidas'] : []),
    ...(unresolved > 0 ? [plural(unresolved, 'comentário em aberto', 'comentários em aberto')] : [])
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
  if (pull.state === 'merged') return `Entrou em ${pull.base}`
  if (pull.state === 'closed') return 'Fechado sem entrar'
  if (pull.asked) return `De ${pull.author}`
  const blocking = blockers(pull)
  if (blocking.length > 0) return blocking.map((text, index) => (index ? text[0]!.toLowerCase() + text.slice(1) : text)).join(', ')
  if (pull.checks === 'running') return 'CI rodando'
  if (pull.review === 'required') return 'Falta uma revisão'
  if (pull.review === 'approved') return 'Aprovado'
  return pull.checks === 'passing' ? 'CI passou, sem pendências' : 'Sem pendências'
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
