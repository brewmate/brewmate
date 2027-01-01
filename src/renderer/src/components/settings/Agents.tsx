import { Check, ChevronDown, Copy, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useId, useState } from 'react'
import { ENGINES, parseArgs, parseEnv } from '../../../../shared/agent-config'
import type { AgentConfig, Engine, FoundAgent, FoundAgents, Settings } from '../../../../shared/types'
import { AgentLogo } from '../AgentLogo'
import { AGENT } from '../../lib/agents'
import { errorMessage } from '../../lib/format'
import { t } from '../../../../shared/i18n'
import { Button, IconButton } from '../ui/Button'

type Props = { settings: Settings; onChange: (agents: Settings['agents']) => Promise<void> }

/** Os agentes deste computador: quais estão instalados, quais aparecem nas escolhas e como cada um abre. */
export function Agents({ settings, onChange }: Props) {
  const [found, setFound] = useState<FoundAgents>()
  const [searching, setSearching] = useState(true)
  const [error, setError] = useState<string>()
  const refresh = useCallback(async () => {
    setSearching(true)
    setError(undefined)
    try {
      setFound(await window.ade.detectAgents())
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setSearching(false)
    }
  }, [])
  useEffect(() => void refresh(), [refresh])

  const engines = Object.keys(ENGINES) as Engine[]
  const row = (engine: Engine) => (
    <AgentItem
      key={engine}
      engine={engine}
      found={found?.[engine]}
      config={settings.agents[engine] ?? {}}
      isDefault={settings.provider === engine}
      onChange={async (config, command) => {
        await onChange({ ...settings.agents, [engine]: config })
        if (command) await refresh()
      }}
    />
  )
  const missing = engines.filter((engine) => found && !found[engine])
  return (
    <section id="agentes">
      <div className="settings-heading">
        <h2>{t('Agents')}</h2>
        <Button type="button" disabled={searching} onClick={() => void refresh()}>
          <RefreshCw className={searching ? 'spinning' : undefined} />
          {searching ? t('Searching…') : t('Refresh')}
        </Button>
      </div>
      <p className="settings-note">{t('Brewmate uses the agents installed on this computer. Changes apply the next time an agent starts.')}</p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {engines.filter((engine) => found?.[engine]).map(row)}
      {missing.length > 0 && <h3>{t('Available to install')}</h3>}
      {missing.map(row)}
    </section>
  )
}

type ItemProps = {
  engine: Engine
  found?: FoundAgent
  config: AgentConfig
  isDefault: boolean
  /** `command` diz se o programa a abrir pode ter mudado. */
  onChange: (config: AgentConfig, command: boolean) => Promise<void>
}

function AgentItem({ engine, found, config, isDefault, onChange }: ItemProps) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const { name } = AGENT[engine]
  const state = found
    ? [found.version ? t('version {version}', { version: found.version }) : t('Installed'), isDefault && t('default for new threads')]
    : [config.command ? t('Could not find {command}', { command: config.command }) : t('Not installed')]
  return (
    <div className="provider agent-item">
      <div className="setting">
        <span className="provider-logo">
          <AgentLogo provider={engine} />
        </span>
        <span className="setting-text">
          {name}
          <small title={found?.path}>{state.filter(Boolean).join(' · ')}</small>
        </span>
        <span className="provider-actions">
          <Button type="button" aria-expanded={open} aria-controls={id} aria-label={t('Configure {name}', { name })} onClick={() => setOpen(!open)}>
            {t('Configure')}
            <ChevronDown className="agent-chevron" />
          </Button>
          {found && (
            <input
              type="checkbox"
              role="switch"
              aria-label={t('Show {name} in the choices', { name })}
              title={isDefault ? t('Choose another agent for new threads before turning this one off.') : t('Show {name} in the choices', { name })}
              disabled={isDefault}
              checked={isDefault || !config.off}
              onChange={(event) => void onChange({ ...config, off: event.target.checked ? undefined : true }, false).catch(() => {})}
            />
          )}
        </span>
      </div>
      {!found && !config.command && <Install command={ENGINES[engine].install} />}
      {open && <ConfigForm id={id} engine={engine} config={config} onChange={onChange} onClose={() => setOpen(false)} />}
    </div>
  )
}

function Install({ command }: { command: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <div className="agent-install">
      <code>{command}</code>
      <IconButton
        type="button"
        label={copied ? t('Copied') : t('Copy the install command')}
        onClick={() => void navigator.clipboard.writeText(command).then(() => setCopied(true))}
      >
        {copied ? <Check /> : <Copy />}
      </IconButton>
    </div>
  )
}

function ConfigForm({
  id,
  engine,
  config,
  onChange,
  onClose
}: { id: string; onClose: () => void } & Pick<ItemProps, 'engine' | 'config' | 'onChange'>) {
  const [command, setCommand] = useState(config.command ?? '')
  const [args, setArgs] = useState(config.args ?? '')
  const [env, setEnv] = useState(config.env ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const badCommand = /[/\\]/.test(command.trim()) && !/^(~?\/|[A-Za-z]:\\)/.test(command.trim())
  const badArgs = parseArgs(args) === undefined
  const badEnv = parseEnv(env) === undefined
  const save = async () => {
    setSaving(true)
    setError(undefined)
    try {
      await onChange({ off: config.off, command, args, env }, true)
      onClose()
    } catch (cause) {
      setError(errorMessage(cause))
      setSaving(false)
    }
  }
  return (
    <form
      id={id}
      className="provider-form"
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        // Fecha só o formulário, não as configurações.
        event.stopPropagation()
        onClose()
      }}
    >
      <label className="field">
        {t('Command')}
        <input
          autoFocus
          spellCheck={false}
          placeholder={ENGINES[engine].command}
          value={command}
          aria-invalid={badCommand}
          onChange={(event) => setCommand(event.target.value)}
        />
        <small>{badCommand ? t('Use a name or the full path.') : t('A name or the full path of the program. Empty uses the installed one.')}</small>
      </label>
      <label className="field">
        {t('Arguments')}
        <input spellCheck={false} value={args} aria-invalid={badArgs} onChange={(event) => setArgs(event.target.value)} />
        <small>{badArgs ? t('Close the quote to save.') : t('Added every time it starts. They can override the permission chosen in the thread.')}</small>
      </label>
      <label className="field">
        {t('Environment variables')}
        <textarea rows={3} spellCheck={false} placeholder="NAME=value" value={env} aria-invalid={badEnv} onChange={(event) => setEnv(event.target.value)} />
        <small>{badEnv ? t('Write one NAME=value per line.') : t('One per line. Saved as plain text on this computer.')}</small>
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="provider-actions">
        <Button type="button" onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button variant="primary" disabled={saving || badCommand || badArgs || badEnv}>
          {t('Save')}
        </Button>
      </div>
    </form>
  )
}
