import type { Schedule } from '../../shared/types'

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

/** Uma tarefa agendada, de um bot ou avulsa. */
export type Scheduled = {
  schedule: Schedule
  /** Abre a thread que faz a tarefa e devolve o id dela. */
  start: () => Promise<string>
  update: (change: Partial<Schedule>) => void
}

/** Começa a tarefa e guarda a thread aberta ou por que ela não abriu. */
export async function runScheduled({ start, update }: Scheduled): Promise<string> {
  try {
    const lastId = await start()
    update({ lastId, error: undefined })
    return lastId
  } catch (error) {
    update({ error: (error instanceof Error ? error.message : String(error)).slice(0, 500) })
    throw error
  }
}

/** Roda as tarefas no horário, só enquanto o app está aberto. `busy` diz se a thread anterior ainda está em andamento. */
export function startScheduler(list: () => Scheduled[], busy: (conversationId: string) => boolean): () => void {
  const tick = (): void => {
    const now = Date.now()
    for (const item of list()) {
      const { schedule, update } = item
      if (!schedule.enabled) continue
      const slot = latestSlot(schedule, now)
      if (slot <= (schedule.since ?? now)) continue
      // Marca antes de começar, para o próximo ciclo não repetir.
      update({ since: slot, error: undefined })
      if (now - slot > GRACE_MS) continue
      if (schedule.lastId && busy(schedule.lastId)) continue
      // O erro já ficou guardado na tarefa.
      runScheduled(item).catch(() => {})
    }
  }
  const timer = setInterval(tick, TICK_MS)
  tick()
  return () => clearInterval(timer)
}
