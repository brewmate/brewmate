import { Plus } from 'lucide-react'
import { useContext } from 'react'
import { GATEWAYS } from '../../shared/gateways'
import type { Provider } from '../../shared/types'
import { AgentLogo, AgentName } from './AgentLogo'
import { AGENT, useProviders } from './agents'
import { Option, Picker } from './Picker'
import { Workspace } from './workspace'

type Props = { value: Provider; onChange: (provider: Provider) => void }

/** Escolha do agente; vale para a thread inteira. */
export function AgentPicker({ value, onChange }: Props) {
  const providers = useProviders(value)
  const { gateways, configure } = useContext(Workspace)
  const more = Object.keys(gateways).length < Object.keys(GATEWAYS).length
  return (
    <Picker name="Agente" value={AGENT[value].name} title="Agente desta thread" button={<AgentName provider={value} />}>
      {(close) => (
        <>
          {providers.map((provider) => (
            <Option
              key={provider}
              checked={provider === value}
              icon={<AgentLogo provider={provider} />}
              title={AGENT[provider].name}
              onPick={() => {
                onChange(provider)
                close()
              }}
            />
          ))}
          {more && (
            <button
              className="picker-more"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                close()
                configure()
              }}
            >
              <Plus />
              <span className="option-text">
                Conectar provedor
                <small>OpenRouter ou OpenCode, com a sua chave</small>
              </span>
            </button>
          )}
        </>
      )}
    </Picker>
  )
}
