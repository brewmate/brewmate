import { tmpdir } from 'node:os'
import { query, type Query, type SDKUserMessage, type SettingSource } from '@anthropic-ai/claude-agent-sdk'
import { engineOf, type Engine, type ModelOption, type Provider, type SlashCommand } from '../../shared/types'
import { launch, loginCommand } from './find-cli'
import { gatewayModels, type GatewayAccess } from './gateway'
import { defaultModel, initialize as initializeCodex, readModels, startCodex } from './codex/connect'
import { initialize } from './acp/initialize'
import { choices, readModel, startDevin } from './devin/connect'
import { startGrok } from './grok/connect'
import type { AppServer } from './codex/app-server'
import { MessageQueue } from './message-queue'
import { t } from '../../shared/i18n'

const TIMEOUT_MS = 30_000
const cache = new Map<Provider | GatewayAccess, Promise<ModelOption[]>>()

/** Pede as listas de novo na próxima vez. */
export const forgetModels = (): void => cache.clear()

/** Os modelos de um agente; lista vazia quando ele não permite escolher. */
export function listModels(provider: Provider): Promise<ModelOption[]> {
  return cached(provider, MODELS[engineOf(provider)])
}

/** Os modelos de um serviço conectado; trocar a chave ou o plano pede a lista de novo. */
export function listGatewayModels(access: GatewayAccess): Promise<ModelOption[]> {
  return cached(access, () => gatewayModels(access))
}

function cached(key: Provider | GatewayAccess, load: () => Promise<ModelOption[]>): Promise<ModelOption[]> {
  let models = cache.get(key)
  if (!models) {
    models = load()
    cache.set(key, models)
    // Uma falha não fica guardada: a próxima tentativa pergunta de novo.
    models.catch(() => cache.delete(key))
  }
  return models
}

const MODELS: Record<Engine, () => Promise<ModelOption[]>> = {
  claude: claudeModels,
  codex: codexModels,
  grok: grokModels,
  devin: devinModels
}

/** Abre o Codex só para listar: não há thread, então nada é gasto. */
async function codexModels(): Promise<ModelOption[]> {
  const cwd = tmpdir()
  const server: AppServer = startCodex(cwd, {
    notification: () => {},
    request: (id) => server.reject(id, 'Unsupported request.'),
    exit: () => {}
  })
  try {
    await initializeCodex(server)
    const models = (await readModels(server)).filter(({ hidden }) => !hidden)
    if (models.length === 0) return []
    // Sem saber o padrão, a lista ainda serve.
    const resolved = await defaultModel(server, cwd, models).catch(() => undefined)
    return [
      { value: 'default', label: t('Default'), description: t('The model set in your Codex'), resolved },
      ...models.map(({ model, displayName, description }) => ({ value: model, label: displayName || model, description, resolved: model }))
    ]
  } finally {
    server.close()
  }
}

/** Abre o Grok só até ele se apresentar: não há sessão, então nada é gasto. */
async function grokModels(): Promise<ModelOption[]> {
  const server = startGrok(tmpdir(), {
    notification: () => {},
    request: (id) => server.reject(id, 'Unsupported request.'),
    exit: () => {}
  })
  try {
    const { availableModels = [], currentModelId } = (await initialize(server))._meta?.modelState ?? {}
    if (availableModels.length === 0) return []
    return [
      { value: 'default', label: t('Default'), description: t('The model set in your Grok'), resolved: currentModelId },
      ...availableModels.map(({ modelId, name, description }) => ({
        value: modelId,
        label: name ?? modelId,
        description: description ?? '',
        resolved: modelId
      }))
    ]
  } finally {
    server.close()
  }
}

async function devinModels(): Promise<ModelOption[]> {
  const cwd = tmpdir()
  const server = startDevin(cwd, {
    notification: () => {},
    request: (id) => server.reject(id, 'Unsupported request.'),
    exit: () => {}
  })
  try {
    const model = await readModel(server, cwd)
    const models = choices(model)
    // Ele só informa os modelos a quem entrou na conta.
    if (models.length === 0) {
      throw new Error(t('Sign in to Devin to see its models: run `{command}` in the Terminal.', { command: loginCommand('devin') }))
    }
    return [
      { value: 'default', label: t('Default'), description: t('The model set in your Devin'), resolved: model?.currentValue || undefined },
      ...models.map(({ value, name, description }) => ({ value, label: name, description: description ?? '', resolved: value }))
    ]
  } finally {
    server.close()
  }
}

function claudeModels(): Promise<ModelOption[]> {
  return askClaude(tmpdir(), ['user'], async (session) => {
    const [models, current] = await Promise.all([
      session.supportedModels(),
      // O padrão da própria pessoa, que pode não ser o recomendado da lista.
      session.getContextUsage({ detail: 'summary' }).then(
        (usage) => usage.model,
        () => undefined
      )
    ])
    return models.map(({ value, displayName, description, resolvedModel }) => ({
      value,
      label: displayName,
      description: value === 'default' ? t('The model set in your Claude Code') : description,
      resolved: value === 'default' ? (current ?? resolvedModel) : resolvedModel
    }))
  })
}

/** Comandos e skills que valem nesta pasta. Só o Claude Code os informa ao app. */
export function listCommands(provider: Provider, cwd: string): Promise<SlashCommand[]> {
  if (engineOf(provider) !== 'claude') return Promise.resolve([])
  return askClaude(cwd, ['user', 'project', 'local'], async (session) => {
    const commands = await session.supportedCommands()
    return commands.map(({ name, description, argumentHint }) => ({ name, description, hint: argumentHint }))
  })
}

/** Abre o Claude Code sem enviar mensagem nenhuma, então nada é gasto. */
async function askClaude<T>(
  cwd: string,
  settingSources: SettingSource[],
  ask: (session: Query) => Promise<T>
): Promise<T> {
  const { command, args, env } = launch('claude')
  const queue = new MessageQueue<SDKUserMessage>()
  const session = query({
    prompt: queue,
    options: {
      cwd,
      env,
      pathToClaudeCodeExecutable: command,
      executableArgs: args,
      persistSession: false,
      settingSources,
      // Só para listar: não roda hooks nem servidores MCP.
      settings: { disableAllHooks: true },
      settingsDelivery: 'argv',
      strictMcpConfig: true
    }
  })
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      ask(session),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(t('Claude Code took too long to respond.'))), TIMEOUT_MS)
      })
    ])
  } finally {
    clearTimeout(timer)
    queue.end()
    session.close()
  }
}
