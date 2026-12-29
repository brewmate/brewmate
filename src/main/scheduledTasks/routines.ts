import { copyFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { isProvider, MODES, type Routine, type RoutineInput } from '../../shared/types'
import { t } from '../../shared/i18n'
import { readSchedule } from './schedule'

const MAX_ROUTINES = 50

type Deps = {
  knowsProject: (cwd: string) => boolean
  onChange: (routines: Routine[]) => void
}

/** As tarefas agendadas que não são de um bot. */
export class Routines {
  private routines: Routine[] = []

  constructor(
    private readonly file: string,
    private readonly deps: Deps
  ) {
    if (!existsSync(file)) return
    try {
      const saved: unknown = JSON.parse(readFileSync(file, 'utf8'))
      if (!Array.isArray(saved) || !saved.every(isRoutine)) throw new Error('format')
      this.routines = saved
    } catch (error) {
      // A próxima gravação passaria por cima do que a pessoa escreveu.
      copyFileSync(file, `${file}.broken`)
      console.error('Could not read the routines; kept a copy', error)
    }
  }

  list(): Routine[] {
    return this.routines
  }

  get(id: string): Routine {
    const routine = this.routines.find((other) => other.id === id)
    if (!routine) throw new Error(t('This task no longer exists.'))
    return routine
  }

  /** Valida o que veio da tela. */
  save(input: RoutineInput, now = Date.now()): string {
    const previous = input.id === undefined ? undefined : this.get(input.id)
    if (!previous && this.routines.length >= MAX_ROUTINES) {
      throw new Error(t('There can be at most {max} scheduled tasks.', { max: MAX_ROUTINES }))
    }
    const { cwd, provider, model, mode } = input
    // Desligar uma tarefa continua possível depois que o projeto sai do app.
    if (typeof cwd !== 'string' || (cwd !== previous?.cwd && !this.deps.knowsProject(cwd))) throw new Error(t('Choose a project.'))
    if (!isProvider(provider)) throw new Error(t('Unknown agent'))
    if (!MODES[provider].includes(mode)) throw new Error(t('This agent does not have that mode.'))
    const routine: Routine = {
      ...readSchedule({ ...input, id: previous?.id ?? '' }, cwd, previous, now),
      provider,
      ...(model && { model }),
      mode
    }
    this.change(previous ? this.routines.map((other) => (other.id === routine.id ? routine : other)) : [...this.routines, routine])
    return routine.id
  }

  /** Registra o que aconteceu com uma tarefa, que pode ter sido apagada enquanto começava. */
  update(id: string, change: Partial<Routine>): void {
    if (!this.routines.some((routine) => routine.id === id)) return
    this.change(this.routines.map((routine) => (routine.id === id ? { ...routine, ...change } : routine)))
  }

  remove(id: string): void {
    this.change(this.routines.filter((routine) => routine.id !== id))
  }

  private change(routines: Routine[]): void {
    writeFileSync(`${this.file}.tmp`, JSON.stringify(routines, null, 2))
    renameSync(`${this.file}.tmp`, this.file)
    this.routines = routines
    this.deps.onChange(routines)
  }
}

function isRoutine(value: unknown): value is Routine {
  const { id, prompt, cwd, time, provider } = (value ?? {}) as Partial<Routine>
  return [id, prompt, cwd, time].every((text) => typeof text === 'string') && isProvider(provider)
}
