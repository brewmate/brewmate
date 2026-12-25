import { FilePen, ListTodo, ShieldCheck, Zap } from 'lucide-react'
import { engineOf, MODES, type Mode, type Provider } from '../../shared/types'
import { Option, Picker } from './Picker'

const MODE: Record<Mode, { label: string; icon: typeof Zap; description: Record<ReturnType<typeof engineOf>, string> }> = {
  ask: {
    label: 'Pedir aprovação',
    icon: ShieldCheck,
    description: {
      claude: 'Comandos e escritas esperam você',
      codex: 'Comandos e escritas esperam você',
      grok: 'Comandos e escritas esperam você, menos o que as regras do seu Grok já liberam'
    }
  },
  edits: {
    label: 'Aceitar edições',
    icon: FilePen,
    description: {
      claude: 'Edita o projeto e roda mkdir, touch, mv, cp e rm nele sem perguntar',
      codex: 'Edita arquivos do projeto sem perguntar; comandos continuam pedindo',
      grok: 'Edita arquivos do projeto sem perguntar; comandos continuam pedindo'
    }
  },
  plan: {
    label: 'Planejar antes',
    icon: ListTodo,
    description: { claude: 'Explora e propõe um plano antes de mudar algo', codex: '', grok: '' }
  },
  auto: {
    label: 'Automático',
    icon: Zap,
    description: { claude: 'Um classificador do Claude decide o que roda sem perguntar', codex: '', grok: '' }
  }
}

type Props = { provider: Provider; mode: Mode; onChange: (mode: Mode) => void }

export function ModePicker({ provider, mode, onChange }: Props) {
  const { label, icon: Icon } = MODE[mode]
  return (
    <Picker
      name="Permissões"
      value={label}
      title="Quanto o agente faz sem perguntar"
      align="left"
      button={
        <>
          <Icon className={`mode-${mode}`} />
          <span className="truncate">{label}</span>
        </>
      }
    >
      {(close) =>
        MODES[provider].map((option) => {
          const { label: title, icon: OptionIcon, description } = MODE[option]
          return (
            <Option
              key={option}
              checked={option === mode}
              title={title}
              description={description[engineOf(provider)]}
              icon={<OptionIcon className={`mode-${option}`} />}
              onPick={() => {
                onChange(option)
                close()
              }}
            />
          )
        })
      }
    </Picker>
  )
}

export const modeDescription = (provider: Provider, mode: Mode): string => MODE[mode].description[engineOf(provider)]

export const MODE_LABEL = Object.fromEntries(
  Object.entries(MODE).map(([mode, { label }]) => [mode, label])
) as Record<Mode, string>
