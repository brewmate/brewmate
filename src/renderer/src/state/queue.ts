import type { Summary } from '@brewmate/contracts/types'

/** O que ainda pede algo da pessoa: tudo que parou e não foi concluído, do mais recente ao mais antigo. */
export const needsYou = (conversations: Summary[]): Summary[] =>
  newest(conversations.filter(({ archived, status, asking, snoozedUntil }) => !archived && status !== 'running' && asking !== 'running' && !snoozedUntil))

export const newest = (conversations: Summary[]): Summary[] =>
  [...conversations].sort((a, b) => b.updatedAt - a.updatedAt)

/** A thread seguinte na fila, voltando ao começo no fim; `undefined` se não houver outra. */
export function nextInLine(conversations: Summary[], id: string | null): Summary | undefined {
  const line = needsYou(conversations)
  const next = line[(line.findIndex((summary) => summary.id === id) + 1) % line.length]
  return next?.id === id ? undefined : next
}

/** Dentro de um projeto, as fixadas vêm antes. */
export const pinnedFirst = (threads: Summary[]): Summary[] =>
  newest(threads).sort((a, b) => Number(b.pinned ?? false) - Number(a.pinned ?? false))
