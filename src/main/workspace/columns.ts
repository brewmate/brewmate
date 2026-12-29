import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { BoardColumn, ColumnInput } from '../../shared/columns'
import type { Bot } from '../../shared/types'
import { t } from '../../shared/i18n'

const MAX_COLUMNS = 12
const MAX_NAME = 40
const MAX_MISSION = 8000

type Deps = {
  knowsProject: (cwd: string) => boolean
  bot: (id: string) => Bot | undefined
  onChange: (columns: BoardColumn[]) => void
}

/** As colunas que a pessoa criou em cada projeto, na ordem do quadro dele. */
export class Columns {
  private columns: BoardColumn[] = []

  constructor(
    private readonly file: string,
    private readonly deps: Deps
  ) {
    if (!existsSync(file)) return
    try {
      const saved: unknown = JSON.parse(readFileSync(file, 'utf8'))
      if (!Array.isArray(saved) || !saved.every(isColumn)) throw new Error('format')
      this.columns = saved
    } catch (error) {
      // A próxima gravação passaria por cima do que a pessoa escreveu.
      copyFileSync(file, `${file}.broken`)
      console.error('Could not read the columns; kept a copy', error)
    }
  }

  list(): BoardColumn[] {
    return this.columns
  }

  get(id: string): BoardColumn {
    const column = this.columns.find((other) => other.id === id)
    if (!column) throw new Error(t('This column no longer exists.'))
    return column
  }

  /** Valida o que veio da tela. */
  save(input: ColumnInput): string {
    const previous = input.id === undefined ? undefined : this.get(input.id)
    // Uma coluna não muda de projeto: as threads dela ficariam para trás.
    const cwd = previous?.cwd ?? input.cwd
    if (!previous && !this.deps.knowsProject(cwd)) throw new Error(t('Unknown project: {cwd}', { cwd: String(cwd) }))
    if (!previous && this.columns.filter((column) => column.cwd === cwd).length >= MAX_COLUMNS) throw new Error(t('There can be at most {max} columns.', { max: MAX_COLUMNS }))
    const name = String(input.name ?? '').trim()
    if (!name || name.length > MAX_NAME) throw new Error(t('Give the column a name with up to {max} letters.', { max: MAX_NAME }))
    const mission = String(input.mission ?? '').trim()
    if (!mission || mission.length > MAX_MISSION) throw new Error(t('Write what the bot should do.'))
    const bot = this.deps.bot(input.botId)
    if (!bot) throw new Error(t('Choose a bot.'))
    if (bot.cwd && bot.cwd !== cwd) throw new Error(t('This bot no longer exists or belongs to another project.'))
    const column: BoardColumn = { id: previous?.id ?? randomUUID(), cwd, name, botId: input.botId, mission }
    const others = this.columns.filter(({ id }) => id !== column.id)
    const { after } = input
    const at =
      after === undefined
        ? previous
          ? this.columns.indexOf(previous)
          : others.length
        : others.findIndex(({ id }) => id === after) + 1
    this.change(others.toSpliced(at, 0, column))
    return column.id
  }

  remove(id: string): void {
    this.change(this.columns.filter((column) => column.id !== id))
  }

  private change(columns: BoardColumn[]): void {
    writeFileSync(`${this.file}.tmp`, JSON.stringify(columns, null, 2))
    renameSync(`${this.file}.tmp`, this.file)
    this.columns = columns
    this.deps.onChange(columns)
  }
}

function isColumn(value: unknown): value is BoardColumn {
  const { id, cwd, name, botId, mission } = (value ?? {}) as Partial<BoardColumn>
  return [id, cwd, name, botId, mission].every((text) => typeof text === 'string')
}
