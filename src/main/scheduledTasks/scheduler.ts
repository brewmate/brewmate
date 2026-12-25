import type { Bot, Schedule } from '@brewmate/contracts/types'

/** Um horário perdido há mais que isto, com o app fechado, não roda mais. */
const GRACE_MS = 60 * 60 * 1000
const TICK_MS = 20_000

/** O horário mais recente, até `now`, em que a tarefa deveria ter rodado. */
export function latestSlot({ every, time, day }: Schedule, now: number): number {
  const [hour, minute] = time.split(':').map(Number) as [number, number]
  const slot = new Date(now)
  if (every === 'hour') {
    slot.setMinutes(minute, 0, 0)
    if (slot.getTime() > now) slot.setHours(slot.getHours() - 1)
    return slot.getTime()
  }
  slot.setHours(hour, minute, 0, 0)
  const fits = (): boolean => {
    if (slot.getTime() > now) return false
    if (every === 'weekday') return slot.getDay() > 0 && slot.getDay() < 6
    return every === 'day' || slot.getDay() === day
  }
  while (!fits()) slot.setDate(slot.getDate() - 1)
  return slot.getTime()
}

type Deps = {
  bots: () => Bot[]
  /** Se a thread anterior ainda está em andamento. */
  busy: (conversationId: string) => boolean
  start: (bot: Bot, schedule: Schedule) => Promise<string>
  update: (botId: string, scheduleId: string, change: Partial<Schedule>) => void
}

/** Roda as tarefas no horário, só enquanto o app está aberto. */
export function startScheduler(deps: Deps): () => void {
  const tick = (): void => {
    const now = Date.now()
    for (const bot of deps.bots()) {
      for (const schedule of bot.schedules) {
        if (!schedule.enabled) continue
        const slot = latestSlot(schedule, now)
        if (slot <= (schedule.since ?? now)) continue
        // Marca antes de começar, para o próximo ciclo não repetir.
        deps.update(bot.id, schedule.id, { since: slot, error: undefined })
        if (now - slot > GRACE_MS) continue
        if (schedule.lastId && deps.busy(schedule.lastId)) continue
        deps.start(bot, schedule).then(
          (lastId) => deps.update(bot.id, schedule.id, { lastId }),
          (error: unknown) => {
            const message = error instanceof Error ? error.message : String(error)
            deps.update(bot.id, schedule.id, { error: message.slice(0, 500) })
          }
        )
      }
    }
  }
  const timer = setInterval(tick, TICK_MS)
  tick()
  return () => clearInterval(timer)
}
