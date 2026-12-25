import { useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import {
  MODES,
  PROVIDERS,
  ZOOMS,
  type ModelOption,
  type Mode,
  type Provider,
  type Settings,
  type Theme
} from '../../shared/types'
import { AgentRow } from './AgentRow'
import { AGENT } from './agents'
import { errorMessage } from './format'
import { MODE_LABEL, modeDescription } from './ModePicker'
import { Providers } from './Providers'
import { Select, type SelectOption } from './Select'
import { Workspace } from './workspace'

const THEMES: [Theme, string][] = [
  ['system', 'Sistema'],
  ['light', 'Claro'],
  ['dark', 'Escuro']
]

type Props = {
  settings: Settings
  version: string
  /** Mostra a escolha na hora, antes de o processo principal gravar. */
  onChange: (settings: Settings) => void
}

/** Cada escolha vale e é gravada na hora. */
export function SettingsPage({ settings, version, onChange }: Props) {
  const { gateways } = useContext(Workspace)
  const [models, setModels] = useState<ModelOption[]>()
  const [error, setError] = useState<string>()
  const page = useRef<HTMLDivElement>(null)
  const set = (change: Partial<Settings>) => {
    setError(undefined)
    const next = { ...settings, ...change }
    onChange(next)
    window.ade.saveSettings(next).catch((cause) => setError(errorMessage(cause)))
  }

  // Ao sair, o foco volta para onde estava.
  useEffect(() => {
    const before = document.activeElement
    page.current?.focus()
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus()
    }
  }, [])
  useEffect(() => {
    let stale = false
    setModels(undefined)
    window.ade.listModels(settings.provider).then(
      (list) => !stale && setModels(list),
      () => !stale && setModels([])
    )
    return () => {
      stale = true
    }
    // Um serviço reconectado pode ter outros modelos.
  }, [settings.provider, gateways])

  const { provider, mode, model } = settings
  return (
    <div ref={page} className="settings" role="region" aria-label="Configurações" tabIndex={-1}>
      <div className="settings-column">
        {error && (
          <p className="error" role="alert">
            Não foi possível salvar: {error}
          </p>
        )}

        <section>
          <h2>Aparência</h2>
          <div className="themes" role="radiogroup" aria-label="Tema">
            {THEMES.map(([theme, label]) => (
              <label key={theme}>
                <input type="radio" name="theme" checked={settings.theme === theme} onChange={() => set({ theme })} />
                <span className="theme-preview" aria-hidden>
                  {theme !== 'dark' && <Miniature scheme="light" />}
                  {theme !== 'light' && <Miniature scheme="dark" />}
                </span>
                {label}
              </label>
            ))}
          </div>
          <Choice
            label="Tamanho da interface"
            options={ZOOMS.map((zoom) => [zoom, `${Math.round(zoom * 100)}%`])}
            value={settings.zoom}
            onChange={(zoom) => set({ zoom })}
          />
          <Switch
            label="Paisagem pontilhada"
            hint="O desenho no fundo do app."
            checked={settings.background}
            onChange={(background) => set({ background })}
          />
        </section>

        <section>
          <h2>Threads novas</h2>
          <p className="settings-note">Dá para trocar antes de enviar cada uma. Bots têm as próprias escolhas.</p>
          <AgentRow
            value={provider}
            onChange={(next) =>
              // Modelo e permissão de um agente podem não existir no outro.
              set({ provider: next, model: undefined, mode: MODES[next].includes(mode) ? mode : 'ask' })
            }
          />
          <SelectRow
            label="Modelo"
            hint={models?.length === 0 ? `O ${AGENT[provider].subject} não informou os modelos.` : undefined}
            value={model ?? ''}
            options={modelOptions(provider, models, model)}
            onChange={(value) => set({ model: value || undefined })}
          />
          <SelectRow
            label="Permissão"
            hint={`${modeDescription(provider, mode)}.`}
            value={mode}
            options={modeOptions(provider)}
            onChange={(value) => set({ mode: value as Mode })}
          />
        </section>

        <Providers />

        <section>
          <h2>Avisos</h2>
          <Switch
            label="Notificações"
            hint="Quando um agente termina ou precisa de você e o app não está em foco."
            checked={settings.notifications}
            onChange={(notifications) => set({ notifications })}
          />
          <Switch
            label="Número no Dock"
            hint="Quantas threads esperam uma resposta sua."
            checked={settings.badge}
            onChange={(badge) => set({ badge })}
          />
        </section>

        <p className="settings-version">Brewmate, versão {version}</p>
      </div>
    </div>
  )
}

/** O app em miniatura, com as cores de verdade do tema. */
function Miniature({ scheme }: { scheme: 'light' | 'dark' }) {
  return (
    <span className="miniature" style={{ colorScheme: scheme }}>
      <i className="miniature-side">
        <i />
        <i />
        <i />
      </i>
      <i className="miniature-main">
        <i />
        <i />
        <i />
      </i>
    </span>
  )
}

type RowProps = { label: string; hint?: string }

function Text({ label, hint, id }: RowProps & { id: string }) {
  return (
    <span className="setting-text">
      <span id={`${id}-label`}>{label}</span>
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </span>
  )
}

export function Switch({ checked, onChange, ...text }: RowProps & { checked: boolean; onChange: (on: boolean) => void }) {
  const id = useId()
  return (
    <label className="setting">
      <Text {...text} id={id} />
      <input
        type="checkbox"
        role="switch"
        aria-labelledby={`${id}-label`}
        aria-describedby={text.hint && `${id}-hint`}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  )
}

export function SelectRow({
  value,
  options,
  onChange,
  ...text
}: RowProps & { value: string; options: SelectOption[]; onChange: (value: string) => void }) {
  const id = useId()
  return (
    <div className="setting">
      <Text {...text} id={id} />
      <Select
        align="right"
        aria-labelledby={`${id}-label`}
        aria-describedby={text.hint && `${id}-hint`}
        value={value}
        options={options}
        onChange={onChange}
      />
    </div>
  )
}

/** O padrão do agente, os modelos que ele informou e o escolhido, mesmo que tenha saído da lista. */
export function modelOptions(provider: Provider, models: ModelOption[] | undefined, chosen?: string): SelectOption[] {
  const listed = models?.filter(({ value }) => value !== 'default') ?? []
  return [
    { value: '', label: `O padrão do ${AGENT[provider].subject}` },
    ...(chosen && !listed.some(({ value }) => value === chosen) ? [{ value: chosen, label: chosen }] : []),
    ...listed.map(({ value, label, description }) => ({ value, label, description }))
  ]
}

export const modeOptions = (provider: Provider): SelectOption[] =>
  MODES[provider].map((value) => ({ value, label: MODE_LABEL[value], description: modeDescription(provider, value) }))

export function Choice<T extends string | number>({
  options,
  value,
  onChange,
  ...text
}: RowProps & { options: [T, ReactNode][]; value: T; onChange: (value: T) => void }) {
  const id = useId()
  return (
    <div className="setting">
      <Text {...text} id={id} />
      <span className="choice" role="radiogroup" aria-labelledby={`${id}-label`}>
        {options.map(([option, label]) => (
          <label key={option}>
            <input type="radio" name={id} checked={option === value} onChange={() => onChange(option)} />
            {label}
          </label>
        ))}
      </span>
    </div>
  )
}
