import { GATEWAYS } from '../../shared/gateways'
import { PROVIDER_NAME, type Gateway, type GatewayPlan, type ModelOption } from '../../shared/types'
import { locale, t } from '../../shared/i18n'

const TIMEOUT_MS = 20_000

/** O que o Claude Code precisa para falar com um serviço no lugar da Anthropic. */
export type GatewayAccess = { id: Gateway; plan?: GatewayPlan; key: string }

type Endpoint = {
  /** O Claude Code acrescenta `/v1/messages`. */
  baseUrl: string
  modelsUrl: string
  /** Responde 401 a uma chave inválida, sem gastar nada. */
  checkUrl: string
  /** O modelo de quem não escolheu nenhum, e o que cada apelido do Claude Code usa. */
  models: { default: string; fable: string; opus: string; sonnet: string; haiku: string }
}

/** Os modelos que o Token Pass cobre; qualquer outro gasta créditos. https://vercel.com/docs/ai-gateway/token-pass */
const TOKEN_PASS = [
  'zai/glm-5.4',
  'zai/glm-5.3',
  'zai/glm-5.3-flash',
  'moonshotai/kimi-k3.1-pro',
  'moonshotai/kimi-k3',
  'deepseek/deepseek-v4.1-flash',
  'deepseek/deepseek-v4.1-flash-1214',
  'deepseek/deepseek-v4.1-flash-1017',
  'amazon/ergo-1.0'
]

function endpointOf({ id, plan }: Pick<GatewayAccess, 'id' | 'plan'>): Endpoint {
  if (id === 'vercel') {
    const modelsUrl = 'https://ai-gateway.vercel.sh/v1/models'
    return {
      baseUrl: 'https://ai-gateway.vercel.sh/claude-code',
      modelsUrl,
      // Sem chave a lista é pública, mas uma chave inválida é recusada.
      checkUrl: modelsUrl,
      models:
        plan === 'pass'
          ? // O Claude Code também usa os apelidos por conta própria: todos precisam estar na assinatura.
            { default: 'zai/glm-5.3[1m]', fable: 'zai/glm-5.3[1m]', opus: 'zai/glm-5.3[1m]', sonnet: 'zai/glm-5.3[1m]', haiku: 'zai/glm-5.3-flash[1m]' }
          : {
              default: 'anthropic/claude-sonnet-5.6[1m]',
              fable: 'anthropic/claude-fable-5.2[1m]',
              opus: 'anthropic/claude-opus-5.6[1m]',
              sonnet: 'anthropic/claude-sonnet-5.6[1m]',
              haiku: 'anthropic/claude-haiku-5.5[1m]'
            }
    }
  }
  if (id === 'openrouter') {
    return {
      baseUrl: 'https://openrouter.ai/api',
      modelsUrl: 'https://openrouter.ai/api/v1/models',
      // A lista de modelos do OpenRouter é pública e aceita qualquer chave.
      checkUrl: 'https://openrouter.ai/api/v1/key',
      models: {
        default: '~anthropic/claude-sonnet-latest[1m]',
        fable: '~anthropic/claude-fable-latest[1m]',
        opus: '~anthropic/claude-opus-latest[1m]',
        sonnet: '~anthropic/claude-sonnet-latest[1m]',
        haiku: '~anthropic/claude-haiku-latest'
      }
    }
  }
  if (plan === 'go') {
    // A assinatura não inclui Opus nem Sonnet: são os equivalentes que a documentação dela indica.
    return {
      baseUrl: 'https://opencode.ai/inference/go/anthropic',
      modelsUrl: 'https://opencode.ai/inference/go/v1/models',
      checkUrl: 'https://opencode.ai/inference/go/v1/models',
      models: { default: 'glm-5.3', fable: 'glm-5.3', opus: 'glm-5.3', sonnet: 'kimi-k3.1-pro', haiku: 'hy4-flash' }
    }
  }
  return {
    baseUrl: 'https://opencode.ai/inference/anthropic',
    modelsUrl: 'https://opencode.ai/inference/v1/models',
    checkUrl: 'https://opencode.ai/inference/v1/models',
    models: {
      default: 'claude-sonnet-5-6',
      fable: 'claude-fable-5-2',
      opus: 'claude-opus-5-6',
      sonnet: 'claude-sonnet-5-6',
      haiku: 'claude-haiku-5-5'
    }
  }
}

export const defaultModel = (access: GatewayAccess): string => endpointOf(access).models.default

/**
 * As variáveis que trocam o destino do Claude Code. As vazias anulam o que a pessoa possa ter
 * configurado para a conta dela, que não pode ir para outro serviço nem desviar esta chave.
 */
export function gatewayEnv(access: GatewayAccess): Record<string, string> {
  const { baseUrl, models } = endpointOf(access)
  return {
    ANTHROPIC_BASE_URL: baseUrl,
    ANTHROPIC_AUTH_TOKEN: access.key,
    ANTHROPIC_API_KEY: '',
    ANTHROPIC_CUSTOM_HEADERS: '',
    ANTHROPIC_MODEL: '',
    ANTHROPIC_SMALL_FAST_MODEL: '',
    CLAUDE_CODE_OAUTH_TOKEN: '',
    CLAUDE_CODE_SUBAGENT_MODEL: '',
    CLAUDE_CODE_USE_BEDROCK: '',
    CLAUDE_CODE_USE_VERTEX: '',
    CLAUDE_CODE_USE_FOUNDRY: '',
    ANTHROPIC_DEFAULT_FABLE_MODEL: models.fable,
    ANTHROPIC_DEFAULT_OPUS_MODEL: models.opus,
    ANTHROPIC_DEFAULT_SONNET_MODEL: models.sonnet,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: models.haiku
  }
}

async function ask(access: GatewayAccess, url: string): Promise<unknown> {
  const name = PROVIDER_NAME[access.id]
  let response: Response
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${access.key}` },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
  } catch {
    throw new Error(t('Could not reach {name}. Check your connection and try again.', { name }))
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error(t('{name} did not accept this key. Check that it was copied in full and is still valid.', { name }))
  }
  if (!response.ok) throw new Error(t('{name} answered with error {status}. Try again in a moment.', { name, status: response.status }))
  return response.json().catch(() => {
    throw new Error(t('{name} gave an answer I did not understand.', { name }))
  })
}

export async function checkKey(access: GatewayAccess): Promise<void> {
  await ask(access, endpointOf(access).checkUrl)
}

type Listed = { value: string; label: string; context?: number; price?: [input: number, output: number] }

/** Os modelos que conversam e usam ferramentas; sem isso o agente não trabalha. */
export async function gatewayModels(access: GatewayAccess): Promise<ModelOption[]> {
  const { modelsUrl, models } = endpointOf(access)
  const { data } = (await ask(access, modelsUrl)) as { data?: unknown }
  if (!Array.isArray(data)) throw new Error(t('{name} gave an answer I did not understand.', { name: PROVIDER_NAME[access.id] }))
  const read = { vercel: fromVercel(access.plan), openrouter: fromOpenRouter, opencode: fromOpenCode(access.plan) }[access.id]
  const listed: Listed[] = data.flatMap(read)
  listed.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
  const fallback = listed.find(({ value }) => value === models.default)
  return [
    {
      value: 'default',
      label: t('Default'),
      description: fallback ? describe(fallback) : '',
      resolved: models.default
    },
    ...listed.map((model) => ({ value: model.value, label: model.label, description: describe(model) }))
  ]
}

const ONE_MILLION = 1_000_000

type VercelModel = {
  id: string
  name?: string
  type?: string
  context_window?: number
  supported_parameters?: string[]
  pricing?: { input?: string; output?: string }
}

const fromVercel =
  (plan: GatewayPlan | undefined) =>
  ({ id, name, type, context_window: context = 0, supported_parameters: supported, pricing }: VercelModel): Listed[] => {
    // Os de lote respondem horas depois.
    if (type !== 'language' || !supported?.includes('tools') || id.endsWith('-batch')) return []
    if (plan === 'pass' && !TOKEN_PASS.includes(id)) return []
    const price = [pricing?.input, pricing?.output].map((value) => Number(value) * ONE_MILLION)
    return [
      {
        // O serviço descarta o sufixo; sem ele, o Claude Code supõe 200 mil tokens.
        value: context >= ONE_MILLION ? `${id}[1m]` : id,
        label: name ?? id,
        context,
        // Na assinatura, o preço por token não é o que a pessoa paga.
        price: plan !== 'pass' && price.every((value) => value >= 0) ? [price[0]!, price[1]!] : undefined
      }
    ]
  }

type OpenRouterModel = {
  id: string
  name: string
  context_length?: number
  pricing?: { prompt?: string; completion?: string }
  supported_parameters?: string[]
  endpoints?: string[]
}

function fromOpenRouter({ id, name, context_length: context = 0, pricing, ...model }: OpenRouterModel): Listed[] {
  if (!model.supported_parameters?.includes('tools')) return []
  if (model.endpoints && !model.endpoints.includes('/api/v1/messages')) return []
  const price = [pricing?.prompt, pricing?.completion].map((value) => Number(value) * ONE_MILLION)
  return [
    {
      // Sem o sufixo, o Claude Code supõe 200 mil tokens; o OpenRouter o descarta.
      value: context >= ONE_MILLION ? `${id}[1m]` : id,
      label: name,
      context,
      // Os que escolhem outro modelo sozinhos informam preço negativo.
      price: price.every((value) => value >= 0) ? [price[0]!, price[1]!] : undefined
    }
  ]
}

type OpenCodeModel = {
  id: string
  name?: string
  type?: string
  capabilities?: { tools?: { supported?: boolean } }
  limit?: { context?: number }
  cost?: { text?: { input?: { price?: number }; output?: { price?: number } } }
}

const fromOpenCode =
  (plan: GatewayPlan | undefined) =>
  ({ id, name, type, capabilities, limit, cost }: OpenCodeModel): Listed[] => {
    if (type !== 'chat' || !capabilities?.tools?.supported) return []
    const input = cost?.text?.input?.price
    const output = cost?.text?.output?.price
    // Os gratuitos só funcionam dentro do próprio OpenCode.
    if (plan !== 'go' && input === 0 && output === 0) return []
    return [
      {
        value: id,
        label: name ?? id,
        context: limit?.context,
        // Na assinatura, o preço por token não é o que a pessoa paga.
        price: plan !== 'go' && input !== undefined && output !== undefined ? [input, output] : undefined
      }
    ]
  }

const dollars = (value: number): string =>
  new Intl.NumberFormat(locale(), { style: 'currency', currency: 'USD', maximumFractionDigits: 3 }).format(value)

function describe({ context, price }: Listed): string {
  const size = !context
    ? ''
    : context >= ONE_MILLION
      ? t('{count}M context', { count: Math.floor(context / ONE_MILLION) })
      : t('{count}K context', { count: Math.round(context / 1000) })
  const cost = !price
    ? ''
    : price[0] === 0 && price[1] === 0
      ? t('Free')
      : t('{input} input, {output} output per million tokens', { input: dollars(price[0]), output: dollars(price[1]) })
  return [cost, size].filter(Boolean).join(' · ')
}

/** Só o que cabe num cabeçalho HTTP. */
export function parseAccess(id: Gateway, key: unknown, plan: unknown): GatewayAccess {
  const text = typeof key === 'string' ? key.trim() : ''
  if (!/^[\x21-\x7e]{8,512}$/.test(text)) throw new Error(t('Paste the whole key, without spaces.'))
  const plans = GATEWAYS[id].plans
  const chosen = plans && (plans.find(([value]) => value === plan) ?? plans[0]!)[0]
  return { id, key: text, ...(chosen && { plan: chosen }) }
}
