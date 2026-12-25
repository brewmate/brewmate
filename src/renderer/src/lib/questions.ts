import { useSyncExternalStore } from 'react'
import type { Confirmation } from '../../../shared/types'

// Num arquivo sem componentes: trocada com o app aberto, a tela continua lendo esta mesma fila. Se a
// fila fosse trocada junto, uma pergunta não apareceria e quem a fez esperaria para sempre.

/** Sem `confirm`, é só um aviso. */
export type Shown = Omit<Confirmation, 'confirm'> & { confirm?: string }

let queue: Shown[] = []
const listeners = new Set<() => void>()
function update(next: Shown[]): void {
  queue = next
  listeners.forEach((listener) => listener())
}
function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const addQuestion = (question: Shown): void => update([...queue, question])
export const dropQuestion = (id: string): void => update(queue.filter((question) => question.id !== id))

/** Avisa que algo falhou, no lugar do `alert` do sistema. */
export const warn = (message: string, detail: string): void => addQuestion({ id: crypto.randomUUID(), message, detail })

/** A pergunta da vez. */
export const useQuestion = (): Shown | undefined => useSyncExternalStore(subscribe, () => queue)[0]
