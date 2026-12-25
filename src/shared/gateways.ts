import type { Label } from './i18n'
import type { Gateway, GatewayPlan } from '@brewmate/contracts/types'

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
