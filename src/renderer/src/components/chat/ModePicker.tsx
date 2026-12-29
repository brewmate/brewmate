import { FilePen, ListTodo, ShieldCheck, Zap } from 'lucide-react'
import { engineOf, MODES, type Engine, type Mode, type Provider } from '../../../../shared/types'
import { Option, Picker } from '../ui/Picker'
import { t, type Label } from '../../../../shared/i18n'

const MODE: Record<Mode, { label: Label; icon: typeof Zap; description: Partial<Record<Engine, Label>> }> = {
  ask: {
    label: 'Ask for approval',
    icon: ShieldCheck,
    description: {
      claude: 'Commands and writes wait for you',
      codex: 'Commands and writes wait for you',
      grok: 'Commands and writes wait for you, except what your Grok rules already allow'
    }
  },
  edits: {
    label: 'Accept edits',
    icon: FilePen,
    description: {
      claude: 'Edits the project and runs mkdir, touch, mv, cp and rm in it without asking',
      codex: 'Edits project files without asking; commands still ask',
      grok: 'Edits project files without asking; commands still ask',
      devin: 'Edits project files without asking; commands ask, except what your Devin rules already allow'
    }
  },
  plan: {
    label: 'Plan first',
    icon: ListTodo,
    description: { claude: 'Explores and proposes a plan before changing anything' }
  },
  auto: {
    label: 'Automatic',
    icon: Zap,
    description: {
      claude: 'A Claude classifier decides what runs without asking',
      devin: 'A Devin model decides what runs without asking, and counts toward your usage'
    }
  }
}

type Props = { provider: Provider; mode: Mode; onChange: (mode: Mode) => void }

export function ModePicker({ provider, mode, onChange }: Props) {
  const { label, icon: Icon } = MODE[mode]
  return (
    <Picker
      name={t('Permissions')}
      value={t(label)}
      title={t('How much the agent does without asking')}
      align="left"
      button={
        <>
          <Icon className={`mode-${mode}`} />
          <span className="truncate">{t(label)}</span>
        </>
      }
    >
      {(close) =>
        MODES[provider].map((option) => {
          const { label: title, icon: OptionIcon } = MODE[option]
          return (
            <Option
              key={option}
              checked={option === mode}
              title={t(title)}
              description={modeDescription(provider, option)}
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

export function modeDescription(provider: Provider, mode: Mode): string {
  const description = MODE[mode].description[engineOf(provider)]
  return description ? t(description) : ''
}

export const MODE_LABEL = Object.fromEntries(
  Object.entries(MODE).map(([mode, { label }]) => [mode, label])
) as Record<Mode, Label>
