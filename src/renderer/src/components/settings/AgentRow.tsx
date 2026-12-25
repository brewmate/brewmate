import type { Provider } from '../../../../shared/types'
import { AgentLogo, AgentName } from '../../AgentLogo'
import { AGENT, useProviders } from '../../lib/agents'
import { Choice, SelectRow } from './SettingsPage'
import { t } from '../../../../shared/i18n'

type Props = { value: Provider; onChange: (provider: Provider) => void }

/** A linha "Agente" de um formulário: lado a lado enquanto cabem, numa lista quando são mais. */
export function AgentRow({ value, onChange }: Props) {
  const providers = useProviders(value)
  if (providers.length <= 2) {
    return (
      <Choice
        label={t('Agent')}
        options={providers.map((provider) => [provider, <AgentName key={provider} provider={provider} />])}
        value={value}
        onChange={onChange}
      />
    )
  }
  return (
    <SelectRow
      label={t('Agent')}
      value={value}
      options={providers.map((provider) => ({
        value: provider,
        label: AGENT[provider].name,
        icon: <AgentLogo provider={provider} />
      }))}
      onChange={(provider) => onChange(provider as Provider)}
    />
  )
}
