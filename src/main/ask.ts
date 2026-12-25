import { randomUUID } from 'node:crypto'
import type { BrowserWindow } from 'electron'
import type { Confirmation } from '@brewmate/contracts/types'

/** As perguntas que estão na tela, à espera da resposta. */
const pending = new Map<string, (yes: boolean) => void>()

/** Pergunta na janela do app. Sem ela para responder, a resposta é não. */
export function ask(window: BrowserWindow | null, question: Omit<Confirmation, 'id'>): Promise<boolean> {
  if (!window || window.isDestroyed()) return Promise.resolve(false)
  const id = randomUUID()
  window.webContents.send('question', { ...question, id })
  return new Promise((resolve) => pending.set(id, resolve))
}

export function settle(id: string, yes: boolean): void {
  pending.get(id)?.(yes)
  pending.delete(id)
}

/** Uma tela fechada ou recarregada perde as perguntas que mostrava. */
export function dropQuestions(window: BrowserWindow): void {
  const drop = (): void => [...pending.keys()].forEach((id) => settle(id, false))
  window.on('closed', drop)
  window.webContents.on('did-start-loading', drop)
  window.webContents.on('render-process-gone', drop)
}
