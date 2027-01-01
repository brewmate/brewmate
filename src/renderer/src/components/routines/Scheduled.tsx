import { MessageSquare, Play } from 'lucide-react'
import { useState } from 'react'
import { avatarOf } from '../../../../shared/avatar'
import { taskTitle } from '../../../../shared/tasks'
import type { Bot, Routine, Schedule, Summary } from '../../../../shared/types'
import { describeSchedule } from '../../lib/bots'
import { errorMessage, folderName } from '../../lib/format'
import { warn } from '../../lib/questions'
import { AgentLogo } from '../AgentLogo'
import { BotAvatar } from '../bots/BotAvatar'
import { t } from '../../../../shared/i18n'
import { Button, IconButton } from '../ui/Button'
import { Switch } from '../ui/Switch'

type Props = {
  routines: Routine[]
  bots: Bot[]
  conversations: Summary[]
  /** Sem projeto não há onde rodar uma tarefa. */
  canCreate: boolean
  onNew: () => void
  onEdit: (id: string) => void
  onEditBot: (id: string) => void
  onOpen: (threadId: string) => void
}

/** Todas as tarefas agendadas: as avulsas e, abaixo, as dos bots, que se mudam no próprio bot. */
export function Scheduled({ routines, bots, conversations, canCreate, onNew, onEdit, onEditBot, onOpen }: Props) {
  const [starting, setStarting] = useState<string>()
  const ofBots = bots.flatMap((bot) => bot.schedules.map((schedule) => ({ bot, schedule })))

  const run = async (id: string) => {
    setStarting(id)
    try {
      onOpen(await window.ade.runRoutine(id))
    } catch (error) {
      void warn(t('Could not run the task'), errorMessage(error))
    } finally {
      setStarting(undefined)
    }
  }
  const toggle = (routine: Routine) =>
    window.ade
      .saveRoutine({ ...routine, enabled: !routine.enabled })
      .catch((error) => warn(t('Could not save: {error}', { error: errorMessage(error) }), ''))

  /** O que toda linha mostra; abrir uma leva a quem a edita. */
  const about = (schedule: Schedule, onClick: () => void) => (
    <button className="routine-open" onClick={onClick}>
      <span className="truncate">{taskTitle({ text: schedule.prompt })}</span>
      <small className="truncate">
        {describeSchedule(schedule)}
        {schedule.cwd && ` · ${folderName(schedule.cwd)}`}
      </small>
      {schedule.error && <small className="error">{schedule.error}</small>}
    </button>
  )
  const last = ({ lastId }: Schedule) =>
    lastId !== undefined &&
    conversations.some(({ id }) => id === lastId) && (
      <IconButton label={t('Open the last run')} onClick={() => onOpen(lastId)}>
        <MessageSquare />
      </IconButton>
    )

  if (routines.length === 0 && ofBots.length === 0) {
    return (
      <div className="inbox-empty">
        <h2>{t('No scheduled tasks')}</h2>
        <p className="muted">{t('They run only while Brewmate is open. If one needs approval, it waits for you.')}</p>
        <Button variant="primary" disabled={!canCreate} onClick={onNew}>
          {t('New scheduled task')}
        </Button>
      </div>
    )
  }
  return (
    <div className="routines">
      <p className="muted">{t('They run only while Brewmate is open. If one needs approval, it waits for you.')}</p>
      {routines.length > 0 && (
        <ul aria-label={t('Scheduled tasks')}>
          {routines.map((routine) => (
            <li key={routine.id} className={routine.enabled ? '' : 'off'}>
              <AgentLogo provider={routine.provider} />
              {about(routine, () => onEdit(routine.id))}
              {last(routine)}
              <IconButton label={t('Run now')} disabled={starting !== undefined} onClick={() => void run(routine.id)}>
                <Play />
              </IconButton>
              <label className="setting">
                <Switch aria-label={t('On')} checked={routine.enabled} onChange={() => void toggle(routine)} />
              </label>
            </li>
          ))}
        </ul>
      )}
      {ofBots.length > 0 && (
        <>
          <h2 className="group">Bots</h2>
          <ul aria-label="Bots">
            {ofBots.map(({ bot, schedule }) => (
              <li key={schedule.id} className={schedule.enabled ? '' : 'off'}>
                <BotAvatar avatar={avatarOf(bot)} />
                {about(schedule, () => onEditBot(bot.id))}
                {last(schedule)}
                <small className="muted">{schedule.enabled ? bot.name : t('Off')}</small>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
