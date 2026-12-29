import type { Provider } from './types'

export const LABELS = ['feature', 'bug', 'design', 'performance', 'security'] as const
export type TaskLabel = (typeof LABELS)[number]
export const isLabel = (value: unknown): value is TaskLabel => LABELS.includes(value as TaskLabel)

/** Quem faz a tarefa. Sem nenhum dos dois, valem as escolhas das Configurações na hora de começar. */
export type Assignee = { botId?: string; provider?: Provider }

/** Algo a fazer num projeto, que ainda não começou. Ao começar, ela dá lugar à thread. */
export type Task = Assignee & {
  id: string
  cwd: string
  /** O pedido ao agente; a primeira linha é o título. */
  text: string
  label?: TaskLabel
  /** A thread dela está sendo criada. */
  starting?: true
}

export type TaskInput = Omit<Task, 'id' | 'starting'> & { id?: string }

export const taskTitle = ({ text }: Pick<Task, 'text'>): string => text.trim().split('\n')[0]!
