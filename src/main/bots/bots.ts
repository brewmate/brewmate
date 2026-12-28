import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isAvatar } from '../../shared/avatar'
import { isProvider, MODES, type Bot, type BotInput, type Schedule } from '../../shared/types'
import { t } from '../../shared/i18n'

const MAX_NAME = 40
const MAX_ROLE = 8000
const MAX_MEMORY = 8000
const MAX_SCHEDULES = 20
const EVERY = ['hour', 'day', 'weekday', 'week']

/** Cada bot é uma pasta com `bot.json` e a memória dele em `MEMORY.md`, ambos legíveis. */
export class Bots {
  private readonly bots = new Map<string, Bot>()

  constructor(
    private readonly dir: string,
    private readonly filesDir: string,
    private readonly knowsProject: (cwd: string) => boolean,
    private readonly onChange: (bots: Bot[]) => void
  ) {
    mkdirSync(dir, { recursive: true })
    for (const id of readdirSync(dir)) {
      try {
        const bot = JSON.parse(readFileSync(join(dir, id, 'bot.json'), 'utf8')) as Bot
        if (bot.id !== id || !bot.name || !Array.isArray(bot.schedules)) throw new Error('format')
        this.bots.set(id, bot)
      } catch (error) {
        console.error(`Skipped bot: ${id}`, error)
      }
    }
  }

  list(): Bot[] {
    const place = ({ order = Number.MAX_SAFE_INTEGER }: Bot): number => order
    return [...this.bots.values()].sort((a, b) => place(a) - place(b) || a.name.localeCompare(b.name))
  }

  get(id: string): Bot | undefined {
    return this.bots.get(id)
  }

  /** A pasta do próprio bot, para conversar e trabalhar sem projeto. Fica mesmo que ele seja apagado. */
  home(id: string): string {
    if (!this.bots.has(id)) throw new Error(t('This bot no longer exists.'))
    const folder = join(this.filesDir, id)
    mkdirSync(folder, { recursive: true })
    return folder
  }

  /** Valida o que veio da tela; uma tarefa nova ou alterada só conta a partir de agora. */
  save(input: BotInput, now = Date.now()): string {
    const previous = input.id ? this.bots.get(input.id) : undefined
    if (input.id && !previous) throw new Error(t('This bot no longer exists.'))
    const name = String(input.name ?? '').trim()
    if (!name || name.length > MAX_NAME) throw new Error(t('Give the bot a name with up to {max} letters.', { max: MAX_NAME }))
    const role = String(input.role ?? '').trim()
    if (role.length > MAX_ROLE) throw new Error(t('The bot description is too long.'))
    if (input.avatar !== undefined && !isAvatar(input.avatar)) throw new Error(t('Unknown drawing.'))
    // Quem ele é não muda: o agente e o modelo ficam os de quando foi criado.
    // Os que vieram antes de ele ser obrigatório escolhem uma vez.
    const { provider, model } = previous?.model ? previous : input
    if (!model) throw new Error(t('Choose a model.'))
    if (!isProvider(provider)) throw new Error(t('Unknown agent'))
    if (!MODES[provider].includes(input.mode)) throw new Error(t('This agent does not have that mode.'))
    if (input.cwd !== undefined) this.checkProject(input.cwd)
    if (!Array.isArray(input.schedules) || input.schedules.length > MAX_SCHEDULES) {
      throw new Error(t('There can be at most {max} scheduled tasks.', { max: MAX_SCHEDULES }))
    }
    const schedules = input.schedules.map((schedule): Schedule => {
      const prompt = String(schedule.prompt ?? '').trim()
      if (!prompt || prompt.length > MAX_ROLE) throw new Error(t('Write what each task should do.'))
      const { every, time, day } = schedule
      if (!EVERY.includes(every) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
        throw new Error(t('Invalid time.'))
      }
      if (!Number.isInteger(day) || day < 0 || day > 6) throw new Error(t('Invalid day.'))
      const cwd = input.cwd ?? schedule.cwd
      if (cwd !== '') this.checkProject(cwd)
      const old = previous?.schedules.find((other) => other.id === schedule.id)
      const same =
        old?.enabled &&
        old.every === every &&
        old.time === time &&
        old.day === day &&
        old.cwd === cwd
      const next: Schedule = {
        id: old?.id ?? randomUUID(),
        prompt,
        every,
        time,
        day,
        cwd,
        enabled: schedule.enabled === true,
        since: same ? old.since : now
      }
      if (old?.lastId) next.lastId = old.lastId
      return next
    })
    const id = previous?.id ?? randomUUID()
    this.write({
      id,
      name,
      ...(input.avatar && { avatar: { shape: input.avatar.shape, color: input.avatar.color, terminal: input.avatar.terminal === true } }),
      role,
      cwd: input.cwd,
      provider,
      model,
      mode: input.mode,
      schedules,
      order: previous?.order
    })
    return id
  }

  /** Registra o que aconteceu com uma tarefa, sem revalidar o bot. */
  updateSchedule(botId: string, scheduleId: string, change: Partial<Schedule>): void {
    const bot = this.bots.get(botId)
    if (!bot) return
    const schedules = bot.schedules.map((schedule) =>
      schedule.id === scheduleId ? { ...schedule, ...change } : schedule
    )
    this.write({ ...bot, schedules })
  }

  reorder(ids: string[]): void {
    ids.forEach((id, order) => {
      const bot = this.bots.get(id)
      if (bot) this.store({ ...bot, order })
    })
    this.onChange(this.list())
  }

  remove(id: string): void {
    if (!this.bots.delete(id)) return
    rmSync(join(this.dir, id), { recursive: true, force: true })
    this.onChange(this.list())
  }

  /** O caminho da memória, criando o arquivo se ainda não existir. */
  memoryFile(id: string): string {
    if (!this.bots.has(id)) throw new Error(t('This bot no longer exists.'))
    const file = join(this.dir, id, 'MEMORY.md')
    if (!existsSync(file)) writeFileSync(file, '')
    return file
  }

  /** O que o agente lê ao começar uma sessão deste bot. */
  instructions(id: string): string | undefined {
    const bot = this.bots.get(id)
    if (!bot) return undefined
    const file = this.memoryFile(id)
    const memory = readFileSync(file, 'utf8').trim().slice(0, MAX_MEMORY)
    return [
      t('You are "{name}", a Brewmate bot.', { name: bot.name }),
      bot.role && t('Your role:\n{role}', { role: bot.role }),
      t('Your memory is in the file {file}. When you learn something useful for future threads (preferences, decisions, progress), note it there in a few lines. Never store passwords, tokens or other secrets.', { file }),
      memory ? t('Current content of the memory:\n<memory>\n{memory}\n</memory>', { memory }) : t('The memory is empty.')
    ]
      .filter(Boolean)
      .join('\n\n')
  }

  private checkProject(cwd: unknown): void {
    if (typeof cwd !== 'string' || !this.knowsProject(cwd)) throw new Error(t('Choose a project.'))
  }

  private write(bot: Bot): void {
    this.store(bot)
    this.onChange(this.list())
  }

  private store(bot: Bot): void {
    mkdirSync(join(this.dir, bot.id), { recursive: true })
    const file = join(this.dir, bot.id, 'bot.json')
    writeFileSync(`${file}.tmp`, JSON.stringify(bot, null, 2))
    renameSync(`${file}.tmp`, file)
    this.bots.set(bot.id, bot)
  }
}
