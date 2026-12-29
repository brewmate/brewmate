import { ChevronRight, Plus } from 'lucide-react'
import { memo, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import type { Task } from '../../../../shared/tasks'
import type { Bot, Provider, Summary } from '../../../../shared/types'
import { useCardMotion } from '../../hooks/useCardMotion'
import { useTotals } from '../../hooks/useTotals'
import { useLanguage } from '../../i18n/useLanguage'
import { COLUMNS, columnOf, laneOf, type Column, type Lane } from '../../lib/board'
import { errorMessage, folderName } from '../../lib/format'
import { warn } from '../../lib/questions'
import { ProjectBadge } from '../ProjectBadge'
import { useNow } from '../sidebar/Sidebar'
import type { ThreadActions } from '../sidebar/threadMenu'
import { TaskCard, ThreadCard, type DragProps } from './Card'
import { TaskDialog } from './TaskDialog'
import { t } from '../../../../shared/i18n'

type Props = {
  /** Os projetos à mostra. */
  shown: string[]
  /** Uma faixa por projeto, com o nome dele. */
  grouped: boolean
  /** Os que aceitam tarefas novas. */
  projects: string[]
  tasks: Task[]
  conversations: Summary[]
  bots: Bot[]
  unread: ReadonlySet<string>
  /** O agente das Configurações. */
  provider: Provider
  onOpen: (id: string) => void
  actions: ThreadActions
}

type Dragged = { cwd: string; from: Column; task?: string; thread?: string }

/** Só o arrasto de um cartão tem este tipo. */
const DRAG_TYPE = 'application/x-brewmate-card'
/** Quantas concluídas aparecem antes de "Mostrar mais". */
const DONE = { alone: 20, grouped: 5 }

/** As faixas recolhidas, lembradas enquanto o app está aberto. */
let lastCollapsed: ReadonlySet<string> = new Set()

/** Onde dá para soltar: o resto das mudanças de coluna é o agente quem faz. */
function accepts({ from, cwd }: Dragged, to: Column, lane: string): boolean {
  if (cwd !== lane) return false
  if (from === 'todo') return to === 'todo' || to === 'working'
  return from === 'done' ? to === 'review' : to === 'done'
}

/** O quadro de um projeto ou, em faixas, o de todos. Com `memo`: enquanto um agente escreve, nada muda aqui. */
export const Board = memo(function Board(props: Props) {
  useLanguage()
  const { shown, grouped, projects, tasks, conversations, bots, unread, provider, onOpen, actions } = props
  const now = useNow()
  const board = useRef<HTMLDivElement>(null)
  const [collapsed, setCollapsed] = useState(lastCollapsed)
  /** Projetos com todas as concluídas à mostra. */
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [editing, setEditing] = useState<{ cwd: string; task?: Task }>()
  const [dragged, setDragged] = useState<Dragged>()
  /** A ordem na tela, enquanto a guardada não é ela. */
  const [order, setOrder] = useState<string[]>()

  const lanes = useMemo(() => shown.map((cwd) => laneOf(cwd, tasks, conversations)), [shown, tasks, conversations])
  const open = lanes.filter(({ cwd }) => !grouped || !collapsed.has(cwd))
  const totalOf = useTotals(open.flatMap(({ review }) => review))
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
  const start = (id: string) => void attempt(window.ade.startTask(id))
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

  const drop = (event: DragEvent, column: Column) => {
    event.preventDefault()
    const { task, thread } = dragged!
    if (task && column === 'todo') {
      if (order) void save(order)
    } else {
      setOrder(undefined)
      if (task) start(task)
      else if (column === 'done') actions.onConclude(thread!)
      else actions.onReopen(thread!)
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
        drag={dragOf(thread.id, { cwd: thread.cwd, from: columnOf(thread), thread: thread.id })}
        actions={actions}
        onOpen={() => onOpen(thread.id)}
      />
    ))

  const cells = (lane: Lane) =>
    COLUMNS.map(([column, name]) => {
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
          <ul aria-label={grouped ? `${folderName(cwd)}: ${t(name)}` : t(name)}>
            {column === 'todo' ? taskCards(lane) : threadCards(column === 'done' ? lane.done.slice(0, limit) : lane[column])}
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

  return (
    <div ref={board} className={`board ${grouped ? 'grouped' : ''}`}>
      {editing && (
        <TaskDialog
          {...editing}
          projects={projects}
          bots={bots}
          provider={provider}
          onClose={() => setEditing(undefined)}
        />
      )}
      <div className="board-columns board-heads">
        {COLUMNS.map(([column, name]) => (
          <h2 key={column}>
            <span className="column-dot" data-column={column} />
            {t(name)}
            <span className="board-count">{lanes.reduce((sum, lane) => sum + lane[column].length, 0)}</span>
          </h2>
        ))}
      </div>
      {lanes.map((lane) => {
        const closed = grouped && collapsed.has(lane.cwd)
        const pending = lane.todo.length + lane.working.length + lane.review.length
        return (
          <section key={lane.cwd} className="lane" aria-label={folderName(lane.cwd)}>
            {grouped && (
              <button className="lane-head" aria-expanded={!closed} title={lane.cwd} onClick={() => toggle(lane.cwd)}>
                <ProjectBadge cwd={lane.cwd} />
                <span className="truncate">{folderName(lane.cwd)}</span>
                <span className="board-count">{pending}</span>
                <ChevronRight />
              </button>
            )}
            {!closed && <div className="board-columns">{cells(lane)}</div>}
          </section>
        )
      })}
    </div>
  )
})
