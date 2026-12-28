import { createContext, useContext } from 'react'
import type { Bot, ConnectedGateways, Settings } from '../../../shared/types'

/** A pasta da thread aberta e atalhos para o painel de mudanças e outras threads. */
export const Workspace = createContext<{
  cwd?: string
  showChanges: () => void
  openThread: (id: string) => void
  /** O bot chamado aqui espera uma resposta da pessoa. */
  botWaiting: boolean
  bots: Bot[]
  gateways: ConnectedGateways
  agents: Settings['agents']
  /** Abre as configurações. */
  configure: () => void
}>({
  showChanges: () => {},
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
