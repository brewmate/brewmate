import { useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import {
  MODES,
  PROVIDERS,
  ZOOMS,
  type ModelOption,
  type Mode,
  type Provider,
  type Settings,
  type Theme,
  type Update
} from '../../../../shared/types'
import { AgentRow } from './AgentRow'
import { AGENT } from '../../lib/agents'
import { errorMessage } from '../../lib/format'
import { MODE_LABEL, modeDescription } from '../chat/ModePicker'
import { Agents } from './Agents'
import { Providers } from './Providers'
import { Select, type SelectOption } from '../ui/Select'
import { useLanguage } from '../../i18n/useLanguage'
import { Workspace } from '../../state/workspace'
import { t, type Label } from '../../../../shared/i18n'

const THEMES: [Theme, Label][] = [
  ['system', 'System'],
  ['light', 'Light'],
  ['dark', 'Dark']
]

type Props = {
  settings: Settings
  version: string
  update?: Update
  /** Mostra a escolha na hora, antes de o processo principal gravar. */
  onChange: (settings: Settings) => void
}

/** Cada escolha vale e é gravada na hora. */
export function SettingsPage({ settings, version, update, onChange }: Props) {
  const { gateways } = useContext(Workspace)
  const language = useLanguage()
  const [models, setModels] = useState<ModelOption[]>()
  const [error, setError] = useState<string>()
  const page = useRef<HTMLDivElement>(null)
  const set = (change: Partial<Settings>) => {
    setError(undefined)
    const next = { ...settings, ...change }
    onChange(next)
    const saving = window.ade.saveSettings(next)
    saving.catch((cause) => setError(errorMessage(cause)))
    return saving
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
  }, [settings.provider, settings.agents, gateways, language])

  const { provider, mode, model } = settings
  return (
    <div ref={page} className="settings" role="region" aria-label={t('Settings')} tabIndex={-1}>
      <div className="settings-column">
        {error && (
          <p className="error" role="alert">
            {t('Could not save: {error}', { error })}
          </p>
        )}

        <section>
          <h2>{t('Appearance')}</h2>
          <div className="themes" role="radiogroup" aria-label={t('Theme')}>
            {THEMES.map(([theme, label]) => (
              <label key={theme}>
                <input type="radio" name="theme" checked={settings.theme === theme} onChange={() => set({ theme })} />
                <span className="theme-preview" aria-hidden>
                  {theme !== 'dark' && <Miniature scheme="light" />}
                  {theme !== 'light' && <Miniature scheme="dark" />}
                </span>
                {t(label)}
              </label>
            ))}
          </div>
          <SelectRow
            label={t('Language')}
            hint={t('Reviews by other agents are written in it too.')}
            value={settings.language}
            options={[
              { value: 'system', label: t('Same as the system') },
              { value: 'en', label: 'English' },
              { value: 'pt', label: 'Português' }
            ]}
            onChange={(value) => set({ language: value as Settings['language'] })}
          />
          <Choice
            label={t('Interface size')}
            options={ZOOMS.map((zoom) => [zoom, `${Math.round(zoom * 100)}%`])}
            value={settings.zoom}
            onChange={(zoom) => set({ zoom })}
          />
          <Switch
            label={t('Dotted footer')}
            hint={t('Details at the bottom of the app.')}
            checked={settings.background}
            onChange={(background) => set({ background })}
          />
        </section>

        <section>
          <h2>{t('New threads')}</h2>
          <p className="settings-note">{t('You can change these before sending each one. Bots have their own choices.')}</p>
          <AgentRow
            value={provider}
            onChange={(next) =>
              // Modelo e permissão de um agente podem não existir no outro.
              set({ provider: next, model: undefined, mode: MODES[next].includes(mode) ? mode : 'ask' })
            }
          />
          <SelectRow
            label={t('Model')}
            hint={models?.length === 0 ? t('{subject} did not report its models.', { subject: AGENT[provider].subject }) : undefined}
            value={model ?? ''}
            options={modelOptions(provider, models, model)}
            onChange={(value) => set({ model: value || undefined })}
          />
          <SelectRow
            label={t('Permission')}
            hint={`${modeDescription(provider, mode)}.`}
            value={mode}
            options={modeOptions(provider)}
            onChange={(value) => set({ mode: value as Mode })}
          />
        </section>

        <Agents settings={settings} onChange={(agents) => set({ agents })} />

        <Providers />

        <section>
          <h2>{t('Alerts')}</h2>
          <Switch
            label={t('Notifications')}
            hint={t('When an agent finishes or needs you and the app is not in focus.')}
            checked={settings.notifications}
            onChange={(notifications) => set({ notifications })}
          />
          <Switch
            label={t('Number on the Dock')}
            hint={t('How many threads are waiting for your answer.')}
            checked={settings.badge}
            onChange={(badge) => set({ badge })}
          />
        </section>

        <div className="settings-version">
          <p>{t('Brewmate, version {version}', { version })}</p>
          {update && (
            <button onClick={() => void window.ade.openOnGitHub(update.url)}>
              {t('Download version {version}', { version: update.version })}
            </button>
          )}
        </div>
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
  disabled,
  ...text
}: RowProps & { value: string; options: SelectOption[]; onChange: (value: string) => void; disabled?: boolean }) {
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
        disabled={disabled}
        onChange={onChange}
      />
    </div>
  )
}

/** O padrão do agente, os modelos que ele informou e o escolhido, mesmo que tenha saído da lista. */
export function modelOptions(provider: Provider, models: ModelOption[] | undefined, chosen?: string): SelectOption[] {
  const listed = models?.filter(({ value }) => value !== 'default') ?? []
  return [
    { value: '', label: t('The {subject} default', { subject: AGENT[provider].subject }) },
    ...(chosen && !listed.some(({ value }) => value === chosen) ? [{ value: chosen, label: chosen }] : []),
    ...listed.map(({ value, label, description }) => ({ value, label, description }))
  ]
}

export const modeOptions = (provider: Provider): SelectOption[] =>
  MODES[provider].map((value) => ({ value, label: t(MODE_LABEL[value]), description: modeDescription(provider, value) }))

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
