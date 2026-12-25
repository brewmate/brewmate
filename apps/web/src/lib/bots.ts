import type { Frequency, Schedule } from '@brewmate/contracts/types'
import { t, type Label } from '@brewmate/shared/i18n'

export const FREQUENCY: Record<Frequency, Label> = {
  hour: 'Every hour',
  day: 'Every day',
  weekday: 'Weekdays',
  week: 'Every week'
}

export const DAYS: Label[] = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function describeSchedule({ every, time, day }: Schedule): string {
  if (every === 'hour') return t('Every hour, at minute {minute}', { minute: time.slice(3) })
  return t('{when} at {time}', { when: t(every === 'week' ? DAYS[day]! : FREQUENCY[every]), time })
}
