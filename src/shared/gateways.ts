import type { Gateway, GatewayPlan } from './types'

/** Serviços que dão acesso a vários modelos com uma chave. Quem trabalha na pasta é o Claude Code. */
export const GATEWAYS: Record<
  Gateway,
  {
    description: string
    /** Onde a pessoa cria a chave. */
    keysUrl: string
    keyExample: string
    /** Quando há mais de um jeito de pagar, cada um tem os próprios modelos. */
    plans?: [GatewayPlan, string][]
  }
> = {
  openrouter: {
    description: 'Modelos de vários fornecedores, pagos com os créditos da sua conta.',
    keysUrl: 'https://openrouter.ai/settings/keys',
    keyExample: 'sk-or-…'
  },
  opencode: {
    description: 'Modelos escolhidos pela equipe do OpenCode, por créditos ou pela assinatura Go.',
    keysUrl: 'https://opencode.ai/docs/console/harnesses/#get-an-api-key',
    keyExample: 'oc_sk_…',
    plans: [
      ['credits', 'Créditos'],
      ['go', 'Assinatura Go']
    ]
  }
}

export const isGateway = (value: unknown): value is Gateway => typeof value === 'string' && Object.hasOwn(GATEWAYS, value)
