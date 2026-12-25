import { useRef, useState, type KeyboardEvent } from 'react'
import { avatarOf } from '../../../../shared/avatar'
import type { Bot, Summary } from '../../../../shared/types'
import { errorMessage, folderName } from '../../lib/format'
import { warn } from '../../lib/questions'
import { Matrix } from '../ui/Matrix'
import { BotAvatar } from './BotAvatar'
import { BotMenu } from './BotMenu'
import { t } from '../../../../shared/i18n'

type Props = { bots: Bot[]; conversations: Summary[]; selected?: string; onOpen: (id: string) => void; onEdit: (id: string) => void }

/** Só o arrasto de um bot tem este tipo; um arquivo solto aqui não é com esta lista. */
const DRAG_TYPE = 'application/x-brewmate-bot'

/** Os bots na barra lateral, na ordem que a pessoa quiser: arrastando ou com ⌥ e as setas. */
export function BotTiles({ bots, conversations, selected, onOpen, onEdit }: Props) {
  const [dragging, setDragging] = useState<string>()
  /** A ordem na tela, enquanto a guardada não é ela. */
  const [order, setOrder] = useState<string[]>()
  const [menu, setMenu] = useState<{ bot: string; at: { x: number; y: number } }>()
  const dropped = useRef(false)
  const ids = order ?? bots.map(({ id }) => id)
  const shown = [...bots].sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))

  const moved = (id: string, to: number): string[] => {
    const next = ids.filter((other) => other !== id)
    next.splice(to, 0, id)
    return next
  }
  const save = async (next: string[]) => {
    setOrder(next)
    try {
      await window.ade.reorderBots(next)
    } catch (error) {
      warn(t('Could not save the order of the bots'), errorMessage(error))
    }
    setOrder(undefined)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, id: string) => {
    // O macOS não tem tecla para o botão direito.
    if (event.key === 'F10' && event.shiftKey) {
      event.preventDefault()
      const { left, bottom } = event.currentTarget.getBoundingClientRect()
      return setMenu({ bot: id, at: { x: left, y: bottom } })
    }
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key]
    if (!step || !event.altKey) return
    event.preventDefault()
    const to = ids.indexOf(id) + step
    if (to < 0 || to >= ids.length) return
    const tile = event.currentTarget
    // Mudar de lugar na página tira o foco do botão.
    void save(moved(id, to)).then(() => tile.focus())
  }

  const chosen = menu && bots.find(({ id }) => id === menu.bot)

  return (
    <div
      className="bot-tiles"
      onDragOver={(event) => {
        if (!dragging) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
      }}
      onDrop={(event) => {
        if (!dragging) return
        event.preventDefault()
        dropped.current = true
        if (order) void save(order)
      }}
    >
      {chosen && <BotMenu bot={chosen} at={menu.at} onEdit={onEdit} onClose={() => setMenu(undefined)} />}
      {shown.map((bot) => {
        const own = conversations.filter(({ botId, archived }) => botId === bot.id && !archived)
        const waiting = own.some(({ status }) => status === 'waiting')
        const working = own.some(({ status }) => status === 'running')
        return (
          <button
            key={bot.id}
            className={`bot-row ${selected === bot.id ? 'selected' : ''} ${dragging === bot.id ? 'dragging' : ''}`}
            title={t('Talk to {name} ({place})', { name: bot.name, place: bot.cwd ? folderName(bot.cwd) : t('all projects') })}
            aria-current={selected === bot.id || undefined}
            aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
            draggable
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = 'move'
              event.dataTransfer.setData(DRAG_TYPE, bot.id)
              dropped.current = false
              setDragging(bot.id)
            }}
            onDragEnter={() => {
              if (dragging && dragging !== bot.id) setOrder(moved(dragging, ids.indexOf(bot.id)))
            }}
            onDragEnd={() => {
              setDragging(undefined)
              // Solto fora da lista, tudo volta ao lugar.
              if (!dropped.current) setOrder(undefined)
            }}
            onKeyDown={(event) => onKeyDown(event, bot.id)}
            onContextMenu={(event) => {
              event.preventDefault()
              setMenu({ bot: bot.id, at: { x: event.clientX, y: event.clientY } })
            }}
            onClick={() => onOpen(bot.id)}
          >
            <BotAvatar avatar={avatarOf(bot)} />
            <span className="truncate">{bot.name}</span>
            {waiting ? (
              <span className="bot-state row-dot waiting">
                <span className="visually-hidden">{t('Needs you')}</span>
              </span>
            ) : (
              working && (
                <span className="bot-state">
                  <Matrix />
                  <span className="visually-hidden">{t('Working')}</span>
                </span>
              )
            )}
          </button>
        )
      })}
    </div>
  )
}
