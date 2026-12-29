import { randomUUID } from 'node:crypto'
import type { Schedule } from '../../shared/types'
import { t } from '../../shared/i18n'

const MAX_PROMPT = 8000
const EVERY = ['hour', 'day', 'weekday', 'week']

/** Valida uma tarefa que veio da tela; uma nova ou alterada só conta a partir de agora. */
export function readSchedule(input: Schedule, cwd: string, old: Schedule | undefined, now: number): Schedule {
  const prompt = String(input.prompt ?? '').trim()
  if (!prompt || prompt.length > MAX_PROMPT) throw new Error(t('Write what each task should do.'))
  const { every, time, day } = input
  if (!EVERY.includes(every) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error(t('Invalid time.'))
  if (!Number.isInteger(day) || day < 0 || day > 6) throw new Error(t('Invalid day.'))
  const same = old?.enabled && old.every === every && old.time === time && old.day === day && old.cwd === cwd
  return {
    id: old?.id ?? randomUUID(),
    prompt,
    every,
    time,
    day,
    cwd,
    enabled: input.enabled === true,
    since: same ? old.since : now,
    ...(old?.lastId && { lastId: old.lastId })
  }
}
