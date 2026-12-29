import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { BoardColumn, ColumnInput } from '../../shared/columns'
import { t } from '../../shared/i18n'

const MAX_COLUMNS = 12
const MAX_NAME = 40
const MAX_MISSION = 8000

type Deps = {
  knowsBot: (id: string) => boolean
  onChange: (columns: BoardColumn[]) => void
}

/** As colunas que a pessoa criou, na ordem dos quadros. */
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
    if (!previous && this.columns.length >= MAX_COLUMNS) throw new Error(t('There can be at most {max} columns.', { max: MAX_COLUMNS }))
    const name = String(input.name ?? '').trim()
    if (!name || name.length > MAX_NAME) throw new Error(t('Give the column a name with up to {max} letters.', { max: MAX_NAME }))
    const mission = String(input.mission ?? '').trim()
    if (!mission || mission.length > MAX_MISSION) throw new Error(t('Write what the bot should do.'))
    if (!this.deps.knowsBot(input.botId)) throw new Error(t('Choose a bot.'))
    const column: BoardColumn = { id: previous?.id ?? randomUUID(), name, botId: input.botId, mission }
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
  const { id, name, botId, mission } = (value ?? {}) as Partial<BoardColumn>
  return [id, name, botId, mission].every((text) => typeof text === 'string')
}
