import { useContext, useState } from 'react'
import { GATEWAYS } from '../../../../shared/gateways'
import { PROVIDER_NAME, type Gateway, type GatewayInfo, type GatewayPlan } from '../../../../shared/types'
import { AgentLogo } from '../AgentLogo'
import { errorMessage } from '../../lib/format'
import { Choice } from './SettingsPage'
import { Workspace } from '../../state/workspace'
import { t } from '../../../../shared/i18n'
import { Button } from '../ui/Button'
import { TextInput } from '../ui/Field'

/** Conectar serviços que dão acesso a outros modelos; cada um conectado vira uma opção de agente. */
export function Providers() {
  const { gateways } = useContext(Workspace)
  return (
    <section id="provedores">
      <h2>{t('Providers')}</h2>
      <p className="settings-note">
        {t('Connect a service to use its models as an agent. Claude Code does the work in the folder, and the service charges for the usage.')}
      </p>
      {(Object.keys(GATEWAYS) as Gateway[]).map((id) => (
        <ProviderRow key={id} id={id} info={gateways[id]} />
      ))}
    </section>
  )
}

function ProviderRow({ id, info }: { id: Gateway; info?: GatewayInfo }) {
  const { description, plans } = GATEWAYS[id]
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string>()
  const plan = plans?.find(([value]) => value === info?.plan)?.[1]
  const disconnect = () => {
    setError(undefined)
    window.ade.disconnectGateway(id).catch((cause) => setError(errorMessage(cause)))
  }
  return (
    <div className="provider">
      <div className="setting">
        <span className="provider-logo">
          <AgentLogo provider={id} />
        </span>
        <span className="setting-text">
          {PROVIDER_NAME[id]}
          <small>
            {info ? [t('Connected'), plan && t(plan), t('key …{hint}', { hint: info.hint })].filter(Boolean).join(' · ') : t(description)}
          </small>
        </span>
        {!editing && (
          <span className="provider-actions">
            {info && (
              <Button type="button" variant="danger" onClick={disconnect}>
                {t('Disconnect')}
              </Button>
            )}
            <Button type="button" onClick={() => setEditing(true)}>
              {info ? t('Change key') : t('Connect')}
            </Button>
          </span>
        )}
      </div>
      {editing && <KeyForm id={id} plan={info?.plan} onClose={() => setEditing(false)} />}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

function KeyForm({ id, plan: current, onClose }: { id: Gateway; plan?: GatewayPlan; onClose: () => void }) {
  const { keysUrl, keyExample, plans } = GATEWAYS[id]
  const name = PROVIDER_NAME[id]
  const [key, setKey] = useState('')
  const [plan, setPlan] = useState(current ?? plans?.[0]?.[0])
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<string>()

  const connect = async () => {
    setChecking(true)
    setError(undefined)
    try {
      await window.ade.connectGateway(id, key, plan)
      onClose()
    } catch (cause) {
      setError(errorMessage(cause))
      setChecking(false)
    }
  }

  return (
    <form
      className="provider-form"
      onSubmit={(event) => {
        event.preventDefault()
        void connect()
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        // Fecha só o formulário, não as configurações.
        event.stopPropagation()
        onClose()
      }}
    >
      {plans && plan && <Choice label={t('How you pay')} options={plans.map(([value, label]) => [value, t(label)])} value={plan} onChange={setPlan} />}
      <TextInput
        label={t('API key')}
        type="password"
        autoFocus
        required
        autoComplete="off"
        spellCheck={false}
        placeholder={keyExample}
        value={key}
        invalid={error !== undefined}
        hint={
          <>
            {t('Encrypted on this computer.')}{' '}
            <a href={keysUrl} target="_blank" rel="noreferrer">
              {t('Create a key at {name}', { name })}
            </a>
          </>
        }
        onChange={(event) => setKey(event.target.value)}
      />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="provider-actions">
        <Button type="button" onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button variant="primary" disabled={checking || !key.trim()}>
          {checking ? t('Checking the key…') : t('Connect')}
        </Button>
      </div>
    </form>
  )
}
