import { useContext, useState } from 'react'
import { GATEWAYS } from '../../shared/gateways'
import { PROVIDER_NAME, type Gateway, type GatewayInfo, type GatewayPlan } from '../../shared/types'
import { AgentLogo } from './AgentLogo'
import { errorMessage } from './format'
import { Choice } from './SettingsPage'
import { Workspace } from './workspace'

/** Conectar serviços que dão acesso a outros modelos; cada um conectado vira uma opção de agente. */
export function Providers() {
  const { gateways } = useContext(Workspace)
  return (
    <section id="provedores">
      <h2>Provedores</h2>
      <p className="settings-note">
        Conecte um serviço para usar os modelos dele como agente. Quem trabalha na pasta é o Claude Code, e o uso é
        cobrado pelo serviço.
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
            {info ? ['Conectado', plan, `chave …${info.hint}`].filter(Boolean).join(' · ') : description}
          </small>
        </span>
        {!editing && (
          <span className="provider-actions">
            {info && (
              <button type="button" className="danger" onClick={disconnect}>
                Desconectar
              </button>
            )}
            <button type="button" onClick={() => setEditing(true)}>
              {info ? 'Trocar chave' : 'Conectar'}
            </button>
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
      {plans && plan && <Choice label="Como você paga" options={plans} value={plan} onChange={setPlan} />}
      <label className="field">
        Chave de API
        <input
          type="password"
          autoFocus
          required
          autoComplete="off"
          spellCheck={false}
          placeholder={keyExample}
          value={key}
          aria-invalid={error !== undefined}
          onChange={(event) => setKey(event.target.value)}
        />
        <small>
          Fica cifrada neste computador.{' '}
          <a href={keysUrl} target="_blank" rel="noreferrer">
            Criar uma chave no {name}
          </a>
        </small>
      </label>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="provider-actions">
        <button type="button" onClick={onClose}>
          Cancelar
        </button>
        <button className="primary" disabled={checking || !key.trim()}>
          {checking ? 'Conferindo a chave…' : 'Conectar'}
        </button>
      </div>
    </form>
  )
}
