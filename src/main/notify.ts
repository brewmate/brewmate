import { app, Notification } from 'electron'
import type { SessionStatus, Summary } from '@brewmate/contracts/types'
import { t } from '@brewmate/shared/i18n'

const last = new Map<string, SessionStatus>()
// Sem uma referência, o aviso some antes do clique.
const shown = new Set<Notification>()
let preferences = { notifications: true, badge: true }

export function setNotifyPreferences(next: typeof preferences): void {
  preferences = next
  updateBadge()
}

export function forget(id: string): void {
  last.delete(id)
  updateBadge()
}

function updateBadge(): void {
  const waiting = [...last.values()].filter((value) => value === 'waiting').length
  app.setBadgeCount(preferences.badge ? waiting : 0)
}

/** Avisa quando uma thread precisa da pessoa ou termina e o app não está em primeiro plano. */
export function notify(summary: Summary, focused: boolean, onClick: () => void): void {
  const { id, title, status, failed, waitingFor } = summary
  const previous = last.get(id)
  last.set(id, status)
  updateBadge()
  if (!preferences.notifications || focused || previous === status || !Notification.isSupported()) return
  let body: string
  if (status === 'waiting') body = t('Needs you: {reason}', { reason: waitingFor ?? t('a request is waiting') })
  else if (status === 'idle' && previous) body = failed ? t('Ended with an error.') : t('Done.')
  else return
  const notification = new Notification({ title, body })
  shown.add(notification)
  notification.on('click', () => {
    shown.delete(notification)
    onClick()
  })
  notification.on('close', () => shown.delete(notification))
  notification.show()
}
