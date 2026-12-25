import type { Frequency, Schedule } from '../../shared/types'

export const FREQUENCY: Record<Frequency, string> = {
  hour: 'A cada hora',
  day: 'Todo dia',
  weekday: 'Dias úteis',
  week: 'Toda semana'
}

export const DAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']

export function describeSchedule({ every, time, day }: Schedule): string {
  if (every === 'hour') return `A cada hora, no minuto ${time.slice(3)}`
  return `${every === 'week' ? DAYS[day] : FREQUENCY[every]} às ${time}`
}
