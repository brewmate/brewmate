import type { AppServer } from '../codex/app-server'
import type { InitializeResponse } from './protocol'

export const HANDSHAKE_MS = 30_000

export function initialize(server: AppServer): Promise<InitializeResponse> {
  return server.request<InitializeResponse>(
    'initialize',
    {
      protocolVersion: 1,
      clientInfo: { name: 'brewmate', title: 'Brewmate', version: '0.0.1' },
      // O agente lê, escreve e roda comandos por conta própria, depois de pedir aprovação.
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      _meta: { clientIdentifier: 'brewmate' }
    },
    HANDSHAKE_MS
  )
}
