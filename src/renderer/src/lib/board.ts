import { isBotFolder } from '../../../shared/bot-files'
import type { BoardColumn } from '../../../shared/columns'
import type { Task, TaskLabel } from '../../../shared/tasks'
import type { Summary } from '../../../shared/types'
import type { Label } from '../../../shared/i18n'
import { newest } from '../state/queue'

/** As que seguem o estado da thread; as criadas pela pessoa ficam entre "Para revisar" e "Pronto". */
export type Column = 'todo' | 'working' | 'review' | 'done'

export const COLUMNS: [Column, Label][] = [
  ['todo', 'To do'],
  ['working', 'Working'],
  ['review', 'To review'],
  ['done', 'Done|column']
]

export const LABEL_NAME: Record<TaskLabel, Label> = {
  feature: 'Feature',
  bug: 'Bug',
  design: 'Design',
  performance: 'Performance',
  security: 'Security'
}

/** Espera a pessoa ou parou com erro. */
export const isStuck = ({ status, asking, failed }: Summary): boolean =>
  status === 'waiting' || asking === 'waiting' || (failed && status === 'idle' && !asking)

/** O id da coluna criada em que a pessoa pôs a thread. Sem uma, a coluna sai do estado, então o quadro nunca discorda dela. */
export function columnOf(thread: Summary, columns: BoardColumn[]): string {
  if (thread.archived) return 'done'
  if (columns.some(({ id }) => id === thread.columnId)) return thread.columnId!
  return thread.status !== 'idle' || thread.asking || thread.failed ? 'working' : 'review'
}

/** Revisões e bots chamados com `@` já aparecem na thread de origem; sem projeto, não há quadro. */
export const onBoard = ({ reviewOf, askedBy, cwd }: Summary): boolean => !reviewOf && !askedBy && !isBotFolder(cwd)

/** `columns` são as criadas neste projeto. */
export type Lane = { cwd: string; columns: BoardColumn[]; todo: Task[]; working: Summary[]; review: Summary[]; done: Summary[]; custom: Record<string, Summary[]> }

export function laneOf(cwd: string, tasks: Task[], conversations: Summary[], allColumns: BoardColumn[]): Lane {
  const columns = allColumns.filter((column) => column.cwd === cwd)
  const threads = newest(conversations.filter((thread) => thread.cwd === cwd && onBoard(thread)))
  const started = new Set(threads.map(({ taskId }) => taskId))
  const inColumn = (column: string) => threads.filter((thread) => columnOf(thread, columns) === column)
  const last = (list: Summary[], late: (thread: Summary) => boolean) => list.sort((a, b) => Number(late(a)) - Number(late(b)))
  return {
    cwd,
    columns,
    // Entre a thread nascer e a tarefa sair da lista, as duas existem.
    todo: tasks.filter((task) => task.cwd === cwd && !started.has(task.id)),
    working: last(inColumn('working'), (thread) => !isStuck(thread)),
    review: last(inColumn('review'), ({ snoozedUntil }) => snoozedUntil !== undefined),
    done: inColumn('done'),
    custom: Object.fromEntries(columns.map(({ id }) => [id, inColumn(id)]))
  }
}

/** Todo projeto, mais os de threads abertas em pastas que saíram da lista. */
export const boardProjects = (projects: string[], conversations: Summary[]): string[] => [
  ...new Set([...projects, ...conversations.filter((thread) => !thread.archived && onBoard(thread)).map(({ cwd }) => cwd)])
]
