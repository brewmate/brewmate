import { AppServer, type Cli } from '../codex/app-server'
import { launch } from '../find-cli'
import { HANDSHAKE_MS, initialize } from '../acp/initialize'
import type { ConfigChoice, ConfigOption, SessionResponse } from '../acp/protocol'

/** Um processo só desta thread: o que o Devin mantém em segundo plano guardaria o ambiente de quem o abriu. */
const DEVIN: Cli = {
  name: 'Devin',
  args: ['acp', '--process-model', 'in-process'],
  envelope: { jsonrpc: '2.0' }
}

export function startDevin(cwd: string, handlers: ConstructorParameters<typeof AppServer>[3]): AppServer {
  const { command, args, env } = launch('devin')
  return new AppServer(command, cwd, env, handlers, { ...DEVIN, args: [...args, ...DEVIN.args] })
}

export const option = (options: ConfigOption[] | null | undefined, id: string): ConfigOption | undefined =>
  options?.find((option) => option.id === id)

/** As opções podem vir em grupos. */
export const choices = (found: ConfigOption | undefined): ConfigChoice[] =>
  (found?.options ?? []).flatMap((entry) => ('options' in entry ? entry.options : [entry]))

/** Abre uma sessão só para ler os modelos e a apaga: nenhuma mensagem é mandada, então nada é gasto. */
export async function readModel(server: AppServer, cwd: string): Promise<ConfigOption | undefined> {
  await initialize(server)
  const { sessionId, configOptions } = await server.request<SessionResponse>('session/new', { cwd, mcpServers: [] }, HANDSHAKE_MS)
  await server.request('session/delete', { sessionId }, HANDSHAKE_MS).catch(() => {})
  return option(configOptions, 'model')
}
