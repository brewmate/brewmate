import { useRef, useState } from 'react'

type Handlers = Record<string, (...args: never[]) => unknown>

/**
 * As mesmas funções a cada renderização, que chamam sempre a versão mais nova. Sem isso, um
 * componente com `memo` renderizaria de novo só porque as funções foram recriadas.
 */
export function useHandlers<T extends Handlers>(handlers: T): T {
  const latest = useRef(handlers)
  latest.current = handlers
  const [stable] = useState(
    () =>
      Object.fromEntries(
        Object.keys(handlers).map((name) => [name, (...args: never[]) => latest.current[name]!(...args)])
      ) as T
  )
  return stable
}
