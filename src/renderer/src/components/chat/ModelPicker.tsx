import { ChevronDown } from 'lucide-react'
import { useCallback, useContext, useEffect, useState } from 'react'
import { isGateway } from '../../../../shared/gateways'
import { modelName } from '../../../../shared/models'
import type { ModelOption, Provider } from '../../../../shared/types'
import { AgentName } from '../AgentLogo'
import { Option, Picker } from '../ui/Picker'
import { Workspace } from '../../state/workspace'
import { t } from '../../../../shared/i18n'

/** A entrada da lista que representa o padrão da pessoa. */
const DEFAULT = 'default'
/** Uma lista maior que esta ganha um campo de busca. */
const SEARCH_FROM = 15
const MAX_SHOWN = 50

type Props = {
  provider: Provider
  chosen?: string
  /** O modelo que o agente informou no último turno. */
  reported?: string
  /** O agente já aparece ao lado. */
  bare?: boolean
  onChange: (model: string | undefined) => void
}

export function ModelPicker({ provider, chosen, reported, bare, onChange }: Props) {
  const [models, setModels] = useState<ModelOption[]>()
  const [failed, setFailed] = useState(false)
  const [search, setSearch] = useState('')
  const [older, setOlder] = useState(false)
  const { gateways } = useContext(Workspace)
  const connection = isGateway(provider) ? gateways[provider] : undefined

  const load = useCallback(() => {
    setFailed(false)
    window.ade.listModels(provider).then(setModels, () => setFailed(true))
    // Reconectar um serviço pode trazer outros modelos.
  }, [provider, connection])
  useEffect(load, [load])

  const fallback = models?.find(({ value }) => value === DEFAULT)
  const selected = chosen ? models?.find(({ value }) => value === chosen) : fallback
  // No padrão, o que o agente informou vale mais: o projeto pode configurar outro modelo.
  const resolved = chosen ? selected?.resolved : (reported ?? fallback?.resolved)
  // Os ids de um serviço não dizem muito; a lista traz o nome.
  const listed = isGateway(provider) && models?.find(({ value }) => value === (chosen ?? resolved))?.label
  const name =
    listed ||
    (resolved ? modelName(resolved) + (resolved.endsWith('[1m]') ? ' 1M' : '') : chosen && modelName(chosen))
  const label = name || t('Default')
  // Quem não escolheu usa o padrão: a lista marca o modelo que ele é, sem uma opção "Padrão" à parte.
  const rest = models?.filter(({ value }) => value !== DEFAULT) ?? []
  const listedAs = (id?: string) => rest.find((model) => id !== undefined && (model.resolved ?? model.value) === id)
  const current = chosen ? selected : listedAs(resolved)
  // Um padrão fora da lista ainda precisa de uma opção para se poder voltar a ele.
  const loose = chosen ? !listedAs(fallback?.resolved) : !current

  // Sem lista para este agente, não há o que escolher.
  if (models?.length === 0) {
    return (
      <span className="model">
        {bare ? t('Default model') : <AgentName provider={provider} />}
        {reported && <span className="muted"> {modelName(reported)}</span>}
      </span>
    )
  }

  return (
    <Picker
      name={t('Model')}
      value={label}
      title={reported ? t('Used in the last turn: {model}', { model: modelName(reported) }) : t('Choose model')}
      version={older ? 'older' : models}
      onOpen={() => {
        setSearch('')
        setOlder(false)
        if (failed) load()
      }}
      button={
        <>
          {!bare && <AgentName provider={provider} />}
          <span className="truncate">{label}</span>
        </>
      }
    >
      {(close) => {
        const option = (value: string | undefined, title: string, description?: string, credits?: boolean) => (
          <Option
            key={value ?? DEFAULT}
            checked={value === (chosen ?? current?.value)}
            title={title}
            description={description}
            tag={credits ? t('Usage credits') : undefined}
            onPick={() => {
              onChange(value)
              close()
            }}
          />
        )
        const words = search.toLowerCase().split(/\s+/).filter(Boolean)
        const found = rest.filter(({ value, label }) => {
          const text = `${label} ${value}`.toLowerCase()
          return words.every((word) => text.includes(word))
        })
        // A escolhida aparece mesmo que a lista seja cortada antes dela.
        const open = found.filter((model) => older || words.length > 0 || !model.older || model === current)
        const shown = open.slice(0, MAX_SHOWN)
        if (words.length === 0 && current && !shown.includes(current)) shown.unshift(current)
        return (
          <>
            {rest.length > SEARCH_FROM && (
              <input
                data-autofocus
                value={search}
                placeholder={t('Search models')}
                aria-label={t('Search models')}
                spellCheck={false}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                  event.preventDefault()
                  event.currentTarget
                    .closest('[role="menu"]')
                    ?.querySelector<HTMLElement>('[role^="menuitem"]:not(:disabled)')
                    ?.click()
                }}
              />
            )}
            {words.length === 0 && (models || failed) && loose && option(undefined, fallback?.resolved ? modelName(fallback.resolved) : t('Default'), fallback?.description)}
            {shown.map((model) => option(model.value, model.label, model.description, model.credits))}
            {open.length < found.length && (
              <button className="muted" role="menuitem" tabIndex={-1} onClick={() => setOlder(true)}>
                {t('More models')}
                <ChevronDown />
              </button>
            )}
            {found.length > MAX_SHOWN && <p>{t('{count} more. Search by name.', { count: found.length - MAX_SHOWN })}</p>}
            {words.length > 0 && found.length === 0 && <p>{t('No model with that name.')}</p>}
            {!models && !failed && <p>{t('Loading models…')}</p>}
            {failed && (
              <>
                <p>{t('Could not load the list of models. The default still applies.')}</p>
                <button role="menuitem" tabIndex={-1} onClick={load}>
                  {t('Try again')}
                </button>
              </>
            )}
          </>
        )
      }}
    </Picker>
  )
}
