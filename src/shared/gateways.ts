import type { Label } from './i18n'
import type { Gateway, GatewayPlan } from './types'

/** Serviços que dão acesso a vários modelos com uma chave. Quem trabalha na pasta é o Claude Code. */
export const GATEWAYS: Record<
  Gateway,
  {
    description: Label
    /** Onde a pessoa cria a chave. */
    keysUrl: string
    keyExample: string
    /** Quando há mais de um jeito de pagar, cada um tem os próprios modelos. */
    plans?: [GatewayPlan, Label][]
  }
> = {
  vercel: {
    description: 'Models from the AI Gateway, with Token Pass or credits.',
    keysUrl: 'https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway%2Fapi-keys',
    keyExample: 'vck_…',
    plans: [
      ['pass', 'Token Pass'],
      ['credits', 'Credits']
    ]
  },
  openrouter: {
    description: 'Models from several vendors, paid with the credits in your account.',
    keysUrl: 'https://openrouter.ai/settings/keys',
    keyExample: 'sk-or-…'
  },
  opencode: {
    description: 'Models chosen by the OpenCode team, with credits or the Go subscription.',
    keysUrl: 'https://opencode.ai/docs/console/harnesses/#get-an-api-key',
    keyExample: 'oc_sk_…',
    plans: [
      ['credits', 'Credits'],
      ['go', 'Go subscription']
    ]
  }
}

export const isGateway = (value: unknown): value is Gateway => typeof value === 'string' && Object.hasOwn(GATEWAYS, value)
