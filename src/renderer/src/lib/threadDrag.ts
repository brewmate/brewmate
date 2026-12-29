import { useSyncExternalStore, type DragEvent } from 'react'

/** Só o arrasto de uma thread tem este tipo. */
const THREAD = 'application/x-brewmate-thread'

// Durante o arrasto o navegador esconde o conteúdo; quem vai receber precisa saber qual thread é.
let dragged: string | undefined
const listeners = new Set<() => void>()

function set(id: string | undefined): void {
  if (dragged === id) return
  dragged = id
  listeners.forEach((listener) => listener())
}

const finish = (): void => {
  set(undefined)
  window.removeEventListener('dragend', finish, true)
  window.removeEventListener('drop', afterDrop, true)
  window.removeEventListener('mousemove', released, true)
}
/** Depois de quem recebe tratar o `drop`. */
const afterDrop = (): void => void setTimeout(finish)
/** Uma linha que muda de grupo no meio do arrasto sai da página, e o `dragend` dela se perde. */
const released = ({ buttons }: MouseEvent): void => {
  if (buttons === 0) finish()
}

export function startThreadDrag(event: DragEvent, id: string): void {
  event.dataTransfer.effectAllowed = 'copyMove'
  event.dataTransfer.setData(THREAD, id)
  window.addEventListener('dragend', finish, true)
  window.addEventListener('drop', afterDrop, true)
  window.addEventListener('mousemove', released, true)
  // Mudar a página dentro do `dragstart` pode cancelar o arrasto.
  setTimeout(() => set(id))
}

/** A thread sendo arrastada agora. */
export const useDraggedThread = (): string | undefined =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => dragged
  )
