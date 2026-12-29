import { useEffect, useState } from 'react'
import type { ModelOption, Provider } from '../../../../shared/types'
import { AgentLogo } from '../AgentLogo'
import { AGENT, useProviders } from '../../lib/agents'
import type { SelectOption } from '../ui/Select'
import { SelectRow } from '../settings/SettingsPage'
import { t } from '../../../../shared/i18n'

type Props = {
  provider: Provider
  model?: string
  /** O bot já existe: só mostra o que ele usa. */
  fixed?: boolean
  onChange: (provider: Provider, model: string) => void
}

/** Agente e modelo numa escolha só: os modelos ficam sob o agente que os roda. */
export function AgentModelRow({ provider, model, fixed, onChange }: Props) {
  const available = useProviders(provider)
  const providers = fixed ? [provider] : available
  /** `null` quando o agente não conseguiu listar; ausente enquanto ele não responde. */
  const [models, setModels] = useState<Partial<Record<Provider, ModelOption[] | null>>>({})
  const key = providers.join()
  useEffect(() => {
    let stale = false
    const keep = (id: Provider, list: ModelOption[] | null) => !stale && setModels((all) => ({ ...all, [id]: list }))
    for (const id of providers) {
      window.ade.listModels(id).then(
        (list) => keep(id, list),
        () => keep(id, null)
      )
    }
    return () => {
      stale = true
    }
  }, [key])

  const optionsOf = (id: Provider): SelectOption[] => {
    // Um bot tem sempre um modelo certo: o padrão do agente mudaria sem ele mudar.
    const listed = models[id]?.filter(({ value }) => value !== 'default') ?? []
    // O dele aparece mesmo que tenha saído da lista.
    const own = id === provider && model && !listed.some(({ value }) => value === model)
    const all: ModelOption[] = [...(own ? [{ value: model, label: model, description: '' }] : []), ...listed]
    return all.map(({ value, label, description, credits }) => ({
      // Um id de modelo pode ter barras; o de agente, não.
      value: `${id}/${value}`,
      label,
      description,
      tag: credits ? t('Usage credits') : undefined,
      picked: `${AGENT[id].name} · ${label}`,
      group: AGENT[id].name,
      icon: <AgentLogo provider={id} />
    }))
  }
  const missing = providers.filter((id) => models[id] === null).map((id) => AGENT[id].name)
  const hint = providers.some((id) => models[id] === undefined)
    ? t('Loading models…')
    : missing.length > 0 && !fixed
      ? t('Does not change after the bot is created. Not available now: {agents}.', { agents: missing.join(', ') })
      : t('Does not change after the bot is created.')

  return (
    <SelectRow
      label={t('Agent and model')}
      hint={hint}
      disabled={fixed}
      value={`${provider}/${model ?? ''}`}
      options={providers.flatMap(optionsOf)}
      onChange={(value) => {
        const slash = value.indexOf('/')
        onChange(value.slice(0, slash) as Provider, value.slice(slash + 1))
      }}
    />
  )
}
