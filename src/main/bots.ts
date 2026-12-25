import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isAvatar } from '../shared/avatar'
import { isProvider, MODES, type Bot, type BotInput, type Schedule } from '../shared/types'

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
    private readonly knowsProject: (cwd: string) => boolean,
    private readonly onChange: (bots: Bot[]) => void
  ) {
    mkdirSync(dir, { recursive: true })
    for (const id of readdirSync(dir)) {
      try {
        const bot = JSON.parse(readFileSync(join(dir, id, 'bot.json'), 'utf8')) as Bot
        if (bot.id !== id || !bot.name || !Array.isArray(bot.schedules)) throw new Error('formato')
        this.bots.set(id, bot)
      } catch (error) {
        console.error(`Bot ignorado: ${id}`, error)
      }
    }
  }

  list(): Bot[] {
    return [...this.bots.values()].sort((a, b) => a.name.localeCompare(b.name))
  }

  get(id: string): Bot | undefined {
    return this.bots.get(id)
  }

  /** Valida o que veio da tela; uma tarefa nova ou alterada só conta a partir de agora. */
  save(input: BotInput, now = Date.now()): string {
    const previous = input.id ? this.bots.get(input.id) : undefined
    if (input.id && !previous) throw new Error('Este bot não existe mais.')
    const name = String(input.name ?? '').trim()
    if (!name || name.length > MAX_NAME) throw new Error(`Dê um nome de até ${MAX_NAME} letras ao bot.`)
    const role = String(input.role ?? '').trim()
    if (role.length > MAX_ROLE) throw new Error('A descrição do bot está longa demais.')
    if (input.avatar !== undefined && !isAvatar(input.avatar)) throw new Error('Desenho desconhecido.')
    if (!isProvider(input.provider)) throw new Error('Agente desconhecido')
    if (!MODES[input.provider].includes(input.mode)) throw new Error('Este agente não tem esse modo.')
    if (input.cwd !== undefined) this.checkProject(input.cwd)
    if (!Array.isArray(input.schedules) || input.schedules.length > MAX_SCHEDULES) {
      throw new Error(`São no máximo ${MAX_SCHEDULES} tarefas agendadas.`)
    }
    const schedules = input.schedules.map((schedule): Schedule => {
      const prompt = String(schedule.prompt ?? '').trim()
      if (!prompt || prompt.length > MAX_ROLE) throw new Error('Escreva o que cada tarefa deve fazer.')
      const { every, time, day } = schedule
      if (!EVERY.includes(every) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
        throw new Error('Horário inválido.')
      }
      if (!Number.isInteger(day) || day < 0 || day > 6) throw new Error('Dia inválido.')
      const cwd = input.cwd ?? schedule.cwd
      this.checkProject(cwd)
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
      ...(input.avatar && { avatar: { shape: input.avatar.shape, color: input.avatar.color } }),
      role,
      cwd: input.cwd,
      provider: input.provider,
      model: input.model,
      mode: input.mode,
      schedules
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

  remove(id: string): void {
    if (!this.bots.delete(id)) return
    rmSync(join(this.dir, id), { recursive: true, force: true })
    this.onChange(this.list())
  }

  /** O caminho da memória, criando o arquivo se ainda não existir. */
  memoryFile(id: string): string {
    if (!this.bots.has(id)) throw new Error('Este bot não existe mais.')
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
      `Você é "${bot.name}", um bot do Brewmate.`,
      bot.role && `Sua função:\n${bot.role}`,
      `Sua memória fica no arquivo ${file}. Quando aprender algo que vale para as próximas ` +
        'threads (preferências, decisões, andamento), anote lá em poucas linhas. Nunca guarde ' +
        'senhas, tokens ou outros segredos.',
      memory ? `Conteúdo atual da memória:\n<memoria>\n${memory}\n</memoria>` : 'A memória está vazia.'
    ]
      .filter(Boolean)
      .join('\n\n')
  }

  private checkProject(cwd: unknown): void {
    if (typeof cwd !== 'string' || !this.knowsProject(cwd)) throw new Error('Escolha um projeto.')
  }

  private write(bot: Bot): void {
    mkdirSync(join(this.dir, bot.id), { recursive: true })
    const file = join(this.dir, bot.id, 'bot.json')
    writeFileSync(`${file}.tmp`, JSON.stringify(bot, null, 2))
    renameSync(`${file}.tmp`, file)
    this.bots.set(bot.id, bot)
    this.onChange(this.list())
  }
}
