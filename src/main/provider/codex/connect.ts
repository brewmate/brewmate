import { AppServer } from './app-server'
import { findCodex } from './find-codex'
import type { ConfigResponse, ListedModel, ModelListResponse } from './protocol'
import { agentEnv } from '../../process/env'
import { t } from '../../../shared/i18n'

export const HANDSHAKE_MS = 30_000
/** Uma lista maior que isto só pode ser um servidor que não para de paginar. */
const MAX_PAGES = 20

export function startCodex(cwd: string, handlers: ConstructorParameters<typeof AppServer>[3]): AppServer {
  const env = agentEnv()
  const command = findCodex(env)
  if (!command) {
    throw new Error(
      t('Could not find the Codex CLI. Install it with `npm install -g @openai/codex`, run `codex login` in the Terminal and send the message again.')
    )
  }
  return new AppServer(command, cwd, env, handlers)
}

export async function initialize(server: AppServer): Promise<void> {
  await server.request(
    'initialize',
    {
      clientInfo: { name: 'brewmate', title: 'Brewmate', version: '0.0.1' },
      // Sem isto o pedido de aprovação não diz quais respostas o Codex oferece.
      capabilities: { experimentalApi: true, requestAttestation: false }
    },
    HANDSHAKE_MS
  )
  server.notify('initialized')
}

export async function readModels(server: AppServer): Promise<ListedModel[]> {
  const models: ListedModel[] = []
  let cursor: string | null = null
  for (let page = 0; page < MAX_PAGES; page++) {
    const response: ModelListResponse = await server.request('model/list', { cursor }, HANDSHAKE_MS)
    models.push(...response.data)
    cursor = response.nextCursor
    if (!cursor) break
  }
  return models
}

/** O modelo que vale nesta pasta sem ninguém escolher: o da configuração da pessoa ou o do Codex. */
export async function defaultModel(server: AppServer, cwd: string, models?: ListedModel[]): Promise<string | undefined> {
  const { config } = await server.request<ConfigResponse>('config/read', { cwd }, HANDSHAKE_MS)
  return config.model ?? (models ?? (await readModels(server))).find(({ isDefault }) => isDefault)?.model
}
