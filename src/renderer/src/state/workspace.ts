import { createContext, useContext } from 'react'
import type { Bot, ConnectedGateways, Settings } from '../../../shared/types'

/** A pasta da thread aberta e atalhos para o painel de mudanças e outras threads. */
export const Workspace = createContext<{
  cwd?: string
  showChanges: () => void
  /** Abre ao lado um plano, pelo id; sem `thread`, o da thread ativa. */
  showDocument: (id: string, thread?: string) => void
  /** Opens beside the thread a file of its folder, by the relative path, at a line if there is one. */
  showFile: (path: string, line?: number, thread?: string) => void
  openThread: (id: string) => void
  /** Runs code in the terminal of the thread; absent where there is no terminal. */
  runCode?: (code: string) => void
  /** The answer that is still being written. */
  arrivingId?: string
  /** O bot chamado aqui espera uma resposta da pessoa. */
  botWaiting: boolean
  bots: Bot[]
  gateways: ConnectedGateways
  agents: Settings['agents']
  /** Abre as configurações. */
  configure: () => void
}>({
  showChanges: () => {},
  showDocument: () => {},
  showFile: () => {},
  openThread: () => {},
  botWaiting: false,
  bots: [],
  gateways: {},
  agents: {},
  configure: () => {}
})

/**
 * Caminho relativo quando está dentro da pasta; qualquer outro fica absoluto, para ninguém
 * aprovar uma escrita em outro lugar achando que é no projeto.
 */
export function relativeTo(cwd: string | undefined, path: string): string {
  if (!cwd || !path.startsWith(`${cwd}/`)) return path
  const rest = path.slice(cwd.length + 1)
  return rest === '' || rest.split('/').includes('..') ? path : rest
}

export function useDisplayPath(): (path: string) => string {
  const { cwd } = useContext(Workspace)
  return (path) => relativeTo(cwd, path)
}
