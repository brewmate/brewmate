import { createContext, useContext } from 'react'
import { isGateway } from '@brewmate/shared/gateways'
import { PROVIDER_NAME, PROVIDERS, type Provider } from '@brewmate/contracts/types'
import { Workspace } from '../state/workspace'

export const AGENT: Record<Provider, { name: string; subject: string }> = {
  claude: { name: 'Claude Code', subject: PROVIDER_NAME.claude },
  codex: { name: 'Codex', subject: PROVIDER_NAME.codex },
  grok: { name: 'Grok', subject: PROVIDER_NAME.grok },
  openrouter: { name: 'OpenRouter', subject: PROVIDER_NAME.openrouter },
  opencode: { name: 'OpenCode', subject: PROVIDER_NAME.opencode }
}

/** O agente da thread aberta, para os textos que o citam. */
export const ProviderContext = createContext<Provider>('claude')

/** Os agentes que dá para escolher: um serviço só aparece conectado, ou se já é o escolhido. */
export function useProviders(value: Provider): Provider[] {
  const { gateways } = useContext(Workspace)
  return PROVIDERS.filter((provider) => !isGateway(provider) || gateways[provider] || provider === value)
}
