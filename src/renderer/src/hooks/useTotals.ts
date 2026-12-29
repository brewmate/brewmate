import { useEffect, useRef, useState } from 'react'
import type { Summary } from '../../../shared/types'

export type Total = { additions: number; deletions: number }

const keyOf = ({ id, updatedAt }: Summary): string => `${id} ${updatedAt}`

/** Quantas linhas cada thread mudou. Só na worktree dela: na pasta do projeto, as mudanças podem ser de outros. */
export function useTotals(threads: Summary[]): (thread: Summary) => Total | undefined {
  const [totals, setTotals] = useState<ReadonlyMap<string, Total | undefined>>(new Map())
  const asked = useRef(new Set<string>())
  const queue = useRef(Promise.resolve())
  const wanted = threads.filter(({ workdir, cwd, worktree }) => workdir !== cwd && !worktree?.removed && !worktree?.missing)

  useEffect(() => {
    for (const thread of wanted) {
      const key = keyOf(thread)
      if (asked.current.has(key)) continue
      asked.current.add(key)
      // Um Git por vez: um quadro cheio não pode travar o computador.
      queue.current = queue.current.then(async () => {
        const changes = await window.ade.getChanges(thread.id).catch(() => undefined)
        const total = changes?.state === 'ok' && changes.files.length > 0 ? changes : undefined
        setTotals((all) => new Map(all).set(key, total && { additions: total.additions, deletions: total.deletions }))
      })
    }
  }, [wanted.map(keyOf).join()])

  return (thread) => totals.get(keyOf(thread))
}
