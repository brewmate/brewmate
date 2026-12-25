import { useCallback, useContext, useEffect, useState } from 'react'
import { isGateway } from '../../shared/gateways'
import type { ModelOption, Provider } from '../../shared/types'
import { AgentName } from './AgentLogo'
import { modelName } from './format'
import { Option, Picker } from './Picker'
import { Workspace } from './workspace'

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
  const label = chosen ? name : name ? `Padrão · ${name}` : 'Padrão'

  // Sem lista para este agente, não há o que escolher.
  if (models?.length === 0) {
    return (
      <span className="model">
        {bare ? 'Modelo padrão' : <AgentName provider={provider} />}
        {reported && <span className="muted"> {modelName(reported)}</span>}
      </span>
    )
  }

  return (
    <Picker
      name="Modelo"
      value={label ?? ''}
      title={reported ? `Em uso no último turno: ${modelName(reported)}` : 'Escolher modelo'}
      version={models}
      onOpen={() => {
        setSearch('')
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
        const option = (value: string | undefined, title: string, description?: string) => (
          <Option
            key={value ?? DEFAULT}
            checked={chosen === value}
            title={title}
            description={description}
            onPick={() => {
              onChange(value)
              close()
            }}
          />
        )
        const rest = models?.filter(({ value }) => value !== DEFAULT) ?? []
        const words = search.toLowerCase().split(/\s+/).filter(Boolean)
        const found = rest.filter(({ value, label }) => {
          const text = `${label} ${value}`.toLowerCase()
          return words.every((word) => text.includes(word))
        })
        // A escolhida aparece mesmo que a lista seja cortada antes dela.
        const shown = found.slice(0, MAX_SHOWN)
        if (words.length === 0 && selected && chosen && !shown.includes(selected)) shown.unshift(selected)
        return (
          <>
            {rest.length > SEARCH_FROM && (
              <input
                data-autofocus
                value={search}
                placeholder="Buscar modelo"
                aria-label="Buscar modelo"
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
            {words.length === 0 && option(undefined, 'Padrão', fallback?.description)}
            {shown.map((model) => option(model.value, model.label, model.description))}
            {found.length > MAX_SHOWN && <p>Mais {found.length - MAX_SHOWN}. Busque pelo nome.</p>}
            {words.length > 0 && found.length === 0 && <p>Nenhum modelo com esse nome.</p>}
            {!models && !failed && <p>Carregando modelos…</p>}
            {failed && (
              <>
                <p>Não foi possível carregar a lista de modelos. O padrão continua valendo.</p>
                <button role="menuitem" tabIndex={-1} onClick={load}>
                  Tentar de novo
                </button>
              </>
            )}
          </>
        )
      }}
    </Picker>
  )
}
