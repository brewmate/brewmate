import { Plus } from 'lucide-react'
import { useContext } from 'react'
import { GATEWAYS } from '../../../../shared/gateways'
import type { Provider } from '../../../../shared/types'
import { AgentLogo, AgentName } from '../AgentLogo'
import { AGENT, useProviders } from '../../lib/agents'
import { Option, Picker } from '../ui/Picker'
import { Workspace } from '../../state/workspace'
import { t } from '../../../../shared/i18n'

type Props = {
  value: Provider
  /** Por que não dá para trocar agora. */
  locked?: string
  onChange: (provider: Provider) => void
}

/** Escolha do agente, antes de a thread começar ou no meio dela. */
export function AgentPicker({ value, locked, onChange }: Props) {
  const providers = useProviders(value)
  const { gateways, configure } = useContext(Workspace)
  const more = Object.keys(gateways).length < Object.keys(GATEWAYS).length
  return (
    <Picker name={t('Agent')} value={AGENT[value].name} title={t('Agent for this thread')} button={<AgentName provider={value} />}>
      {(close) => (
        <>
          {providers.map((provider) => (
            <Option
              key={provider}
              checked={provider === value}
              disabled={locked !== undefined && provider !== value}
              icon={<AgentLogo provider={provider} />}
              title={AGENT[provider].name}
              onPick={() => {
                onChange(provider)
                close()
              }}
            />
          ))}
          {locked && <p>{locked}</p>}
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
                {t('Connect provider')}
                <small>{t('Vercel, OpenRouter or OpenCode, with your key')}</small>
              </span>
            </button>
          )}
        </>
      )}
    </Picker>
  )
}
