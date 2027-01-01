import { ChevronRight, Pencil, Plus } from 'lucide-react'
import { Fragment, memo, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from 'react'
import { avatarOf } from '../../../../shared/avatar'
import type { BoardColumn } from '../../../../shared/columns'
import type { Task } from '../../../../shared/tasks'
import type { Bot, Provider, Summary } from '../../../../shared/types'
import { useCardMotion } from '../../hooks/useCardMotion'
import { useTotals } from '../../hooks/useTotals'
import { useLanguage } from '../../i18n/useLanguage'
import { COLUMNS, columnOf, laneOf, type Lane } from '../../lib/board'
import { errorMessage, folderName } from '../../lib/format'
import { warn } from '../../lib/questions'
import { BotAvatar } from '../bots/BotAvatar'
import { ProjectBadge } from '../ProjectBadge'
import { useNow } from '../sidebar/Sidebar'
import type { ThreadActions } from '../sidebar/threadMenu'
import { TaskCard, ThreadCard, type DragProps } from './Card'
import { ColumnDialog } from './ColumnDialog'
import { TaskDialog } from './TaskDialog'
import { t } from '../../../../shared/i18n'
import { IconButton } from '../ui/Button'

type Props = {
  /** Os projetos à mostra. */
  shown: string[]
  /** Uma faixa por projeto, com o nome dele. */
  grouped: boolean
  /** Os que aceitam tarefas novas. */
  projects: string[]
  tasks: Task[]
  /** As criadas pela pessoa, de todos os projetos. */
  columns: BoardColumn[]
  conversations: Summary[]
  bots: Bot[]
  unread: ReadonlySet<string>
  /** O agente das Configurações. */
  provider: Provider
  onOpen: (id: string) => void
  onNewBot: () => void
  actions: ThreadActions
}

type Dragged = { cwd: string; from: string; task?: string; thread?: string }

/** Só o arrasto de um cartão tem este tipo. */
const DRAG_TYPE = 'application/x-brewmate-card'
/** Quantas concluídas aparecem antes de "Mostrar mais". */
const DONE = { alone: 20, grouped: 5 }

/** As faixas recolhidas, lembradas enquanto o app está aberto. */
let lastCollapsed: ReadonlySet<string> = new Set()

const isFixed = (id: string): boolean => COLUMNS.some(([column]) => column === id)

/** Onde dá para soltar: o resto das mudanças de coluna é o agente quem faz. */
function accepts({ from, cwd }: Dragged, to: string, lane: string): boolean {
  if (cwd !== lane || (from === to && from !== 'todo')) return false
  if (from === 'todo') return to === 'todo' || to === 'working' || !isFixed(to)
  if (!isFixed(to) || to === 'done') return true
  return to === 'review' && (from === 'done' || !isFixed(from))
}

/** O quadro de um projeto ou, em faixas, o de todos. Com `memo`: enquanto um agente escreve, nada muda aqui. */
export const Board = memo(function Board(props: Props) {
  useLanguage()
  const { shown, grouped, projects, tasks, columns, conversations, bots, unread, provider, onOpen, onNewBot, actions } = props
  const now = useNow()
  const board = useRef<HTMLDivElement>(null)
  const [collapsed, setCollapsed] = useState(lastCollapsed)
  /** Projetos com todas as concluídas à mostra. */
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [editing, setEditing] = useState<{ cwd: string; task?: Task }>()
  /** Sem `id`, cria uma coluna no projeto. */
  const [editingColumn, setEditingColumn] = useState<{ cwd: string; id?: string }>()
  const [dragged, setDragged] = useState<Dragged>()
  /** A ordem na tela, enquanto a guardada não é ela. */
  const [order, setOrder] = useState<string[]>()

  const lanes = useMemo(() => shown.map((cwd) => laneOf(cwd, tasks, conversations, columns)), [shown, tasks, conversations, columns])
  const open = lanes.filter(({ cwd }) => !grouped || !collapsed.has(cwd))
  const totalOf = useTotals(open.flatMap(({ review, custom }) => [...review, ...Object.values(custom).flat()]))
  useCardMotion(board, dragged !== undefined)

  // Um cartão que muda de coluna durante o arrasto sai da página sem avisar que o arrasto acabou.
  useEffect(() => {
    if (!dragged) return
    const onMove = ({ buttons }: MouseEvent) => {
      if (buttons !== 0) return
      setDragged(undefined)
      setOrder(undefined)
    }
    window.addEventListener('mousemove', onMove)
    return () => window.removeEventListener('mousemove', onMove)
  }, [dragged])

  const toggle = (cwd: string) => {
    const next = new Set(collapsed)
    if (!next.delete(cwd)) next.add(cwd)
    lastCollapsed = next
    setCollapsed(next)
  }
  const attempt = async (work: Promise<unknown>) => {
    try {
      await work
    } catch (error) {
      warn(t('That did not work'), errorMessage(error))
    }
  }
  const start = (id: string, column?: string) => void attempt(window.ade.startTask(id, column))
  const save = async (ids: string[]) => {
    setOrder(ids)
    await attempt(window.ade.reorderTasks(ids))
    setOrder(undefined)
  }
  const sorted = (todo: Task[]): Task[] =>
    order ? [...todo].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)) : todo
  const moved = (todo: Task[], id: string, to: number): string[] => {
    const next = todo.map((task) => task.id).filter((other) => other !== id)
    next.splice(to, 0, id)
    return next
  }

  const drop = (event: DragEvent, column: string) => {
    event.preventDefault()
    const { task, thread } = dragged!
    if (task && column === 'todo') {
      if (order) void save(order)
    } else {
      setOrder(undefined)
      // Fora das criadas, a thread segue o próprio estado.
      const created = isFixed(column) ? undefined : column
      if (task) start(task, created)
      else if (column === 'done') actions.onConclude(thread!)
      else void attempt(window.ade.moveThread(thread!, created))
    }
    setDragged(undefined)
  }
  /** O lugar sai da altura do ponteiro: pelo cartão embaixo dele, a troca se desfaria sozinha. */
  const hoverTodo = (event: DragEvent, lane: Lane) => {
    const id = dragged?.task
    if (!id) return
    const others = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-card]')].filter(({ dataset }) => dataset.card !== id)
    const to = others.filter((card) => {
      const { top, height } = card.getBoundingClientRect()
      return top + height / 2 < event.clientY
    }).length
    const todo = sorted(lane.todo)
    if (todo.findIndex((task) => task.id === id) !== to) setOrder(moved(todo, id, to))
  }
  const dragOf = (id: string, card: Dragged): DragProps => ({
    dragging: dragged !== undefined && (dragged.task ?? dragged.thread) === id,
    onDragStart: (event) => {
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData(DRAG_TYPE, id)
      setDragged(card)
    },
    onDragEnd: () => {
      // Solto fora, tudo volta ao lugar. Depois de `drop`, quem cuida da ordem é `save`.
      if (dragged) setOrder(undefined)
      setDragged(undefined)
    }
  })

  const taskCards = (lane: Lane) => {
    const todo = sorted(lane.todo)
    return todo.map((task, index) => (
      <TaskCard
        key={task.id}
        task={task}
        bot={bots.find(({ id }) => id === task.botId)}
        first={index === 0}
        last={index === todo.length - 1}
        drag={dragOf(task.id, { cwd: lane.cwd, from: 'todo', task: task.id })}
        onEdit={() => setEditing({ cwd: lane.cwd, task })}
        onStart={() => start(task.id)}
        onRemove={() => void attempt(window.ade.removeTask(task.id))}
        onMove={(step) => {
          const focused = document.activeElement
          // Mudar de lugar na página tira o foco do cartão.
          void save(moved(todo, task.id, index + step)).then(() => focused instanceof HTMLElement && focused.focus())
        }}
      />
    ))
  }
  const threadCards = (threads: Summary[]) =>
    threads.map((thread) => (
      <ThreadCard
        key={thread.id}
        thread={thread}
        bot={bots.find(({ id }) => id === thread.botId)}
        now={now}
        unread={unread.has(thread.id)}
        total={thread.archived ? undefined : totalOf(thread)}
        drag={dragOf(thread.id, { cwd: thread.cwd, from: columnOf(thread, columns), thread: thread.id })}
        actions={actions}
        onOpen={() => onOpen(thread.id)}
      />
    ))

  const headsOf = (lane: Lane): { id: string; name: string; custom?: BoardColumn }[] => {
    const heads = COLUMNS.map(([id, name]) => ({ id: id as string, name: t(name) }))
    return heads.toSpliced(-1, 0, ...lane.columns.map((custom) => ({ id: custom.id, name: custom.name, custom })))
  }
  const threadsIn = (lane: Lane, id: string): Summary[] =>
    id === 'working' || id === 'review' || id === 'done' ? lane[id] : (lane.custom[id] ?? [])

  const cells = (lane: Lane) =>
    headsOf(lane).map(({ id: column, name }) => {
      const { cwd } = lane
      const limit = expanded.has(cwd) ? Infinity : grouped ? DONE.grouped : DONE.alone
      const hidden = column === 'done' ? Math.max(0, lane.done.length - limit) : 0
      const target = dragged && accepts(dragged, column, cwd)
      return (
        <div
          key={column}
          className={`board-cell ${target ? 'target' : ''}`}
          onDragOver={(event) => {
            if (!target) return
            event.preventDefault()
            event.dataTransfer.dropEffect = 'move'
            if (column === 'todo') hoverTodo(event, lane)
          }}
          onDrop={(event) => target && drop(event, column)}
        >
          <ul aria-label={grouped ? `${folderName(cwd)}: ${name}` : name}>
            {column === 'todo' ? taskCards(lane) : threadCards(column === 'done' ? lane.done.slice(0, limit) : threadsIn(lane, column))}
          </ul>
          {column === 'todo' && projects.includes(cwd) && (
            <button className="board-add" onClick={() => setEditing({ cwd })}>
              <Plus /> {t('New task')}
            </button>
          )}
          {hidden > 0 && (
            <button className="board-add" onClick={() => setExpanded(new Set([...expanded, cwd]))}>
              {t('Show {count} more', { count: hidden })}
            </button>
          )}
        </div>
      )
    })

  const columnCount = (lane: Lane) => ({ '--columns': COLUMNS.length + lane.columns.length }) as CSSProperties
  const heads = (lane: Lane) => (
    <div className="board-columns board-heads" style={columnCount(lane)}>
      {headsOf(lane).map(({ id, name, custom }) => {
        const bot = bots.find((other) => other.id === custom?.botId)
        return (
          <h2 key={id} title={custom && `${bot?.name ?? t('Deleted bot')}: ${custom.mission}`}>
            {bot ? <BotAvatar avatar={avatarOf(bot)} /> : <span className="column-dot" data-column={custom ? 'broken' : id} />}
            <span className="truncate">{name}</span>
            <span className="board-count">{(id === 'todo' ? lane.todo : threadsIn(lane, id)).length}</span>
            {custom && (
              <IconButton
                className="push"
                title={t('Edit column')}
                label={t('Edit column: {name}', { name })}
                onClick={() => setEditingColumn({ cwd: lane.cwd, id })}
              >
                <Pencil />
              </IconButton>
            )}
          </h2>
        )
      })}
      {projects.includes(lane.cwd) && (
        <IconButton label={t('New column')} onClick={() => setEditingColumn({ cwd: lane.cwd })}>
          <Plus />
        </IconButton>
      )}
    </div>
  )

  return (
    <div ref={board} className={`board ${grouped ? 'grouped' : ''}`}>
      {editingColumn && (
        <ColumnDialog
          key={editingColumn.id ?? editingColumn.cwd}
          column={columns.find(({ id }) => id === editingColumn.id)}
          cwd={editingColumn.cwd}
          showProject={grouped}
          columns={columns.filter(({ cwd }) => cwd === editingColumn.cwd)}
          bots={bots.filter(({ cwd }) => !cwd || cwd === editingColumn.cwd)}
          onNewBot={onNewBot}
          onClose={() => setEditingColumn(undefined)}
        />
      )}
      {editing && (
        <TaskDialog
          {...editing}
          projects={projects}
          bots={bots}
          provider={provider}
          onClose={() => setEditing(undefined)}
        />
      )}
      {!grouped && lanes.map((lane) => <Fragment key={lane.cwd}>{heads(lane)}</Fragment>)}
      {lanes.map((lane) => {
        const closed = grouped && collapsed.has(lane.cwd)
        const pending = lane.todo.length + lane.working.length + lane.review.length + Object.values(lane.custom).flat().length
        return (
          <section key={lane.cwd} className="lane" style={columnCount(lane)} aria-label={folderName(lane.cwd)}>
            {grouped && (
              <button className="lane-head" aria-expanded={!closed} title={lane.cwd} onClick={() => toggle(lane.cwd)}>
                <ProjectBadge cwd={lane.cwd} />
                <span className="truncate">{folderName(lane.cwd)}</span>
                <span className="board-count">{pending}</span>
                <ChevronRight />
              </button>
            )}
            {/* Cada projeto tem as próprias colunas, então cada faixa tem os próprios títulos. */}
            {!closed && grouped && heads(lane)}
            {!closed && <div className="board-columns">{cells(lane)}</div>}
          </section>
        )
      })}
    </div>
  )
})
