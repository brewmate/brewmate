import { useCallback, useEffect, useRef, useState } from 'react'
import type { Changes } from '@brewmate/contracts/changes'
import { errorMessage } from '../lib/format'

type Result = { id: string; changes: Changes; version: number }

/** Lê o Git uma vez por vez e descarta respostas de uma thread que já não está aberta. */
export function useChanges(id: string | undefined, signal: string) {
  const [result, setResult] = useState<Result>()
  const current = useRef(id)
  const busy = useRef(false)
  const again = useRef(false)

  const refresh = useCallback(async () => {
    again.current = true
    if (busy.current) return
    busy.current = true
    while (again.current) {
      again.current = false
      const target = current.current
      if (!target) break
      const changes = await window.ade
        .getChanges(target)
        .catch((error: unknown): Changes => ({ state: 'error', message: errorMessage(error) }))
      if (target !== current.current) again.current = true
      else {
        setResult((last) => ({ id: target, changes, version: (last?.version ?? 0) + 1 }))
      }
    }
    busy.current = false
  }, [])

  useEffect(() => {
    current.current = id
    void refresh()
  }, [id, signal, refresh])

  useEffect(() => {
    const onFocus = () => void refresh()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refresh])

  return {
    changes: result && result.id === id ? result.changes : undefined,
    version: result?.version ?? 0,
    refresh
  }
}
