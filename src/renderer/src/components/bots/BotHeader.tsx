import { CalendarClock } from 'lucide-react'
import { useState } from 'react'
import { avatarOf } from '../../../../shared/avatar'
import type { Bot } from '../../../../shared/types'
import { BotAvatar } from './BotAvatar'
import { BotMenu } from './BotMenu'
import { describeSchedule } from '../../lib/bots'
import { t } from '../../../../shared/i18n'

type Props = { bot: Bot; onEdit: (id: string) => void }

/** O topo da tela de um bot: quem ele é e o que tem agendado. */
export function BotHeader({ bot, onEdit }: Props) {
  const [menu, setMenu] = useState<{ x: number; y: number }>()
  return (
    <div
      className="bot-header"
      onContextMenu={(event) => {
        event.preventDefault()
        setMenu({ x: event.clientX, y: event.clientY })
      }}
    >
      {menu && <BotMenu bot={bot} at={menu} onEdit={onEdit} onClose={() => setMenu(undefined)} />}
      <BotAvatar avatar={avatarOf(bot)} />
      <h2>{bot.name}</h2>
      {bot.role && <p className="bot-role">{bot.role}</p>}
      {bot.schedules.length > 0 && (
        <ul className="bot-schedules" aria-label={t('Scheduled tasks')}>
          {bot.schedules.map((schedule) => (
            <li key={schedule.id} className={schedule.enabled ? '' : 'off'}>
              <CalendarClock />
              <span className="truncate">{schedule.prompt}</span>
              <small>{schedule.enabled ? describeSchedule(schedule) : t('Off')}</small>
              {schedule.error && <small className="error">{schedule.error}</small>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
