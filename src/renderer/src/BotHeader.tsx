import { BookText, CalendarClock, Settings2 } from 'lucide-react'
import { avatarOf } from '../../shared/avatar'
import type { Bot } from '../../shared/types'
import { AgentName } from './AgentLogo'
import { BotAvatar } from './BotAvatar'
import { describeSchedule } from './bots'
import { errorMessage, folderName } from './format'
import { warn } from './Questions'

type Props = { bot: Bot; onEdit: () => void }

/** O topo da tela de um bot: quem ele é e o que tem agendado. */
export function BotHeader({ bot, onEdit }: Props) {
  return (
    <div className="bot-header">
      <BotAvatar avatar={avatarOf(bot)} />
      <h2>{bot.name}</h2>
      <p className="muted">
        <AgentName provider={bot.provider} /> · {bot.cwd ? folderName(bot.cwd) : 'Todos os projetos'}
      </p>
      {bot.role && <p className="bot-role">{bot.role}</p>}
      <div className="bot-actions">
        <button onClick={onEdit}>
          <Settings2 /> Editar
        </button>
        <button onClick={() => void window.ade.openMemory(bot.id).catch((error) => warn('Não foi possível abrir a memória', errorMessage(error)))}>
          <BookText /> Memória
        </button>
      </div>
      {bot.schedules.length > 0 && (
        <ul className="bot-schedules" aria-label="Tarefas agendadas">
          {bot.schedules.map((schedule) => (
            <li key={schedule.id} className={schedule.enabled ? '' : 'off'}>
              <CalendarClock />
              <span className="truncate">{schedule.prompt}</span>
              <small>{schedule.enabled ? describeSchedule(schedule) : 'Desligada'}</small>
              {schedule.error && <small className="error">{schedule.error}</small>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
