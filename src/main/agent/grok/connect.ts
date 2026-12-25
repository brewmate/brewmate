import { AppServer, type Cli } from '../../provider/codex/app-server'
import { findGrok } from '../../provider/codex/find-codex'
import { agentEnv } from '../env'
import type { InitializeResponse } from './protocol'
import { t } from '../../../shared/i18n'

const HANDSHAKE_MS = 30_000

/** Um processo só desta thread, que não se atualiza sozinho no meio do trabalho. */
const GROK: Cli = {
  name: 'Grok',
  args: ['--no-auto-update', 'agent', '--no-leader', 'stdio'],
  envelope: { jsonrpc: '2.0' }
}

export function startGrok(cwd: string, handlers: ConstructorParameters<typeof AppServer>[3]): AppServer {
  const env = agentEnv()
  const command = findGrok(env)
  if (!command) {
    throw new Error(
      t('Could not find the Grok CLI. Install it with `curl -fsSL https://x.ai/cli/install.sh | bash`, run `grok login` in the Terminal and send the message again.')
    )
  }
  return new AppServer(command, cwd, env, handlers, GROK)
}

export function initialize(server: AppServer): Promise<InitializeResponse> {
  return server.request<InitializeResponse>(
    'initialize',
    {
      protocolVersion: 1,
      clientInfo: { name: 'brewmate', title: 'Brewmate', version: '0.0.1' },
      // O Grok lê, escreve e roda comandos por conta própria, depois de pedir aprovação.
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      _meta: { clientIdentifier: 'brewmate' }
    },
    HANDSHAKE_MS
  )
}
