import { useRef, useState } from 'react'
import { avatarOf } from '../../../../shared/avatar'
import { LABELS, type Task, type TaskInput, type TaskLabel } from '../../../../shared/tasks'
import type { Bot, Provider } from '../../../../shared/types'
import { AGENT, useProviders } from '../../lib/agents'
import { LABEL_NAME } from '../../lib/board'
import { errorMessage, folderName } from '../../lib/format'
import { AgentLogo } from '../AgentLogo'
import { BotAvatar } from '../bots/BotAvatar'
import { ProjectBadge } from '../ProjectBadge'
import { SelectRow } from '../settings/SettingsPage'
import { t } from '../../../../shared/i18n'
import { Button } from '../ui/Button'
import { FormDialog } from '../ui/Dialog'
import { TextArea } from '../ui/Field'

type Props = {
  /** Ausente ao criar uma tarefa. */
  task?: Task
  /** O projeto em que ela começa. */
  cwd: string
  projects: string[]
  bots: Bot[]
  /** O agente de quem não escolhe nenhum. */
  provider: Provider
  onClose: () => void
}

export function TaskDialog({ task, cwd, projects, bots, provider, onClose }: Props) {
  const [draft, setDraft] = useState<TaskInput>(() => task ?? { cwd, text: '' })
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)
  const text = useRef<HTMLTextAreaElement>(null)
  const providers = useProviders(draft.provider ?? provider)
  const set = (change: Partial<TaskInput>) => setDraft((current) => ({ ...current, ...change }))

  const save = async () => {
    if (saving || !draft.text.trim()) return
    setSaving(true)
    setError(undefined)
    try {
      const { id, cwd, text, label, botId, provider } = draft
      await window.ade.saveTask({ id, cwd, text, label, botId, provider })
      onClose()
    } catch (cause) {
      setError(errorMessage(cause))
      setSaving(false)
    }
  }

  return (
    <FormDialog
      title={task ? t('Edit task') : t('New task')}
      initialFocus={text}
      onClose={onClose}
      onSubmit={() => void save()}
      error={error}
      footer={
        <>
          <Button type="button" className="push" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button variant="primary" disabled={saving || !draft.text.trim()}>
            {task ? t('Save') : t('Create task')}
          </Button>
        </>
      }
    >
      <TextArea
        label={t('What to do')}
        ref={text}
        required
        rows={5}
        value={draft.text}
        placeholder={t('The first line is the title. The whole text goes to the agent.')}
        onChange={(event) => set({ text: event.target.value })}
      />
      <SelectRow
        label={t('Project')}
        value={draft.cwd}
        options={projects.map((path) => ({ value: path, label: folderName(path), icon: <ProjectBadge cwd={path} /> }))}
        onChange={(next) => {
          const bot = bots.find(({ id }) => id === draft.botId)
          // O bot de outro projeto não vai junto.
          set({ cwd: next, ...(bot?.cwd && bot.cwd !== next && { botId: undefined }) })
        }}
      />
      <SelectRow
        label={t('Label')}
        value={draft.label ?? ''}
        options={[
          { value: '', label: t('No label') },
          ...LABELS.map((label) => ({ value: label, label: t(LABEL_NAME[label]), icon: <span className={`label-dot ${label}`} /> }))
        ]}
        onChange={(label) => set({ label: (label || undefined) as TaskLabel | undefined })}
      />
      <SelectRow
        label={t('Who does it')}
        value={draft.botId ? `bot/${draft.botId}` : (draft.provider ?? '')}
        options={[
          { value: '', label: t('Default agent'), description: t('The one in Settings when it starts') },
          ...bots
            .filter((bot) => !bot.cwd || bot.cwd === draft.cwd)
            .map((bot) => ({ value: `bot/${bot.id}`, label: bot.name, icon: <BotAvatar avatar={avatarOf(bot)} />, group: 'Bots' })),
          ...providers.map((id) => ({ value: id, label: AGENT[id].name, icon: <AgentLogo provider={id} />, group: t('Agents') }))
        ]}
        onChange={(value) =>
          set(
            value.startsWith('bot/')
              ? { botId: value.slice(4), provider: undefined }
              : { botId: undefined, provider: (value || undefined) as Provider | undefined }
          )
        }
      />
    </FormDialog>
  )
}
