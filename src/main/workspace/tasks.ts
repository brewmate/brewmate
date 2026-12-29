import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { isLabel, type Task, type TaskInput } from '../../shared/tasks'
import { isProvider, type Bot } from '../../shared/types'
import { t } from '../../shared/i18n'

const MAX_TEXT = 20_000

type Deps = {
  knowsProject: (cwd: string) => boolean
  bot: (id: string) => Bot | undefined
  onChange: (tasks: Task[]) => void
}

/** O que falta fazer em cada projeto, na ordem que a pessoa deu. */
export class Tasks {
  private tasks: Task[] = []
  private readonly starting = new Set<string>()

  /** `started` são as tarefas que já têm thread: uma queda pode ter deixado a tarefa para trás. */
  constructor(
    private readonly file: string,
    started: ReadonlySet<string>,
    private readonly deps: Deps
  ) {
    if (!existsSync(file)) return
    try {
      const saved: unknown = JSON.parse(readFileSync(file, 'utf8'))
      if (!Array.isArray(saved) || !saved.every(isTask)) throw new Error('format')
      this.tasks = saved.filter(({ id }) => !started.has(id))
    } catch (error) {
      // A próxima gravação passaria por cima do que a pessoa escreveu.
      copyFileSync(file, `${file}.broken`)
      console.error('Could not read the tasks; kept a copy', error)
    }
  }

  list(): Task[] {
    return this.tasks.map((task) => (this.starting.has(task.id) ? { ...task, starting: true } : task))
  }

  /** Valida o que veio da tela. */
  save(input: TaskInput): string {
    const previous = input.id === undefined ? undefined : this.get(input.id)
    const text = String(input.text ?? '').trim()
    if (!text) throw new Error(t('Write what to do.'))
    if (text.length > MAX_TEXT) throw new Error(t('The task is too long.'))
    const { cwd, label, botId, provider } = input
    if (!this.deps.knowsProject(cwd)) throw new Error(t('Unknown project: {cwd}', { cwd: String(cwd) }))
    if (label !== undefined && !isLabel(label)) throw new Error(t('Unknown label.'))
    if (provider !== undefined && !isProvider(provider)) throw new Error(t('Unknown agent'))
    if (botId !== undefined) {
      const bot = this.deps.bot(botId)
      if (!bot || (bot.cwd && bot.cwd !== cwd)) throw new Error(t('This bot no longer exists or belongs to another project.'))
    }
    const task: Task = {
      id: previous?.id ?? randomUUID(),
      cwd,
      text,
      ...(label && { label }),
      ...(botId ? { botId } : provider && { provider })
    }
    this.change(previous ? this.tasks.map((other) => (other.id === task.id ? task : other)) : [...this.tasks, task])
    return task.id
  }

  remove(id: string): void {
    this.get(id)
    this.change(this.tasks.filter((task) => task.id !== id))
  }

  /** As citadas trocam de lugar entre si; as outras ficam onde estavam. */
  reorder(ids: string[]): void {
    const place = new Map(ids.map((id, index) => [id, index]))
    const moved = this.tasks.filter(({ id }) => place.has(id)).sort((a, b) => place.get(a.id)! - place.get(b.id)!)
    this.change(this.tasks.map((task) => (place.has(task.id) ? moved.shift()! : task)))
  }

  /** Cria a thread com `create` e só então tira a tarefa da lista; se falhar, ela continua lá. */
  async start(id: string, create: (task: Task) => Promise<string>): Promise<string> {
    const task = this.get(id)
    this.starting.add(id)
    this.deps.onChange(this.list())
    try {
      const thread = await create(task)
      this.starting.delete(id)
      this.change(this.tasks.filter((other) => other.id !== id))
      return thread
    } finally {
      if (this.starting.delete(id)) this.deps.onChange(this.list())
    }
  }

  /** A tarefa, desde que ainda dê para mexer nela. */
  get(id: string): Task {
    const task = this.tasks.find((other) => other.id === id)
    if (!task) throw new Error(t('This task no longer exists.'))
    if (this.starting.has(id)) throw new Error(t('This task is already starting.'))
    return task
  }

  private change(tasks: Task[]): void {
    // Troca atômica, e antes de valer na tela: o que ela mostra está gravado.
    writeFileSync(`${this.file}.tmp`, JSON.stringify(tasks, null, 2))
    renameSync(`${this.file}.tmp`, this.file)
    this.tasks = tasks
    this.deps.onChange(this.list())
  }
}

function isTask(value: unknown): value is Task {
  const { id, cwd, text } = (value ?? {}) as Partial<Task>
  return typeof id === 'string' && typeof cwd === 'string' && typeof text === 'string'
}
