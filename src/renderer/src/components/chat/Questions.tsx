import { useEffect, useId, useRef, useSyncExternalStore } from 'react'
import type { Confirmation } from '@brewmate/contracts/types'
import { t } from '../../../../shared/i18n'

/** Sem `confirm`, é só um aviso. */
type Shown = Omit<Confirmation, 'confirm'> & { confirm?: string }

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

/** Avisa que algo falhou, no lugar do `alert` do sistema. */
export function warn(message: string, detail: string): void {
  update([...queue, { id: crypto.randomUUID(), message, detail }])
}

/** As perguntas do processo principal e os avisos da tela, um por vez. */
export function Questions() {
  const [first] = useSyncExternalStore(subscribe, () => queue)
  useEffect(() => window.ade.onQuestion((question) => update([...queue, question])), [])
  if (!first) return null
  return (
    <QuestionDialog
      key={first.id}
      question={first}
      onAnswer={(yes) => {
        if (first.confirm) window.ade.answerQuestion(first.id, yes)
        update(queue.filter(({ id }) => id !== first.id))
      }}
    />
  )
}

function QuestionDialog({ question, onAnswer }: { question: Shown; onAnswer: (yes: boolean) => void }) {
  const { message, detail, confirm, danger } = question
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const safe = useRef<HTMLButtonElement>(null)
  const yes = useRef(false)
  useEffect(() => {
    dialog.current?.showModal()
    // Enter sem pensar não apaga nada.
    safe.current?.focus()
  }, [])
  return (
    <dialog
      ref={dialog}
      className="question"
      role="alertdialog"
      aria-labelledby={`${id}-message`}
      aria-describedby={`${id}-detail`}
      tabIndex={-1}
      // Todo caminho passa por aqui, inclusive o Escape; ao fechar, o foco volta para onde estava.
      onClose={() => onAnswer(yes.current)}
      // Os atalhos da tela esperam a resposta.
      onKeyDown={(event) => event.stopPropagation()}
    >
      <h2 id={`${id}-message`}>{message}</h2>
      <p id={`${id}-detail`}>{detail}</p>
      <footer>
        <button ref={safe} type="button" onClick={() => dialog.current?.close()}>
          {confirm ? t('Cancel') : t('Got it')}
        </button>
        {confirm && (
          <button
            type="button"
            className={danger ? 'primary danger' : 'primary'}
            onClick={() => {
              yes.current = true
              dialog.current?.close()
            }}
          >
            {confirm}
          </button>
        )}
      </footer>
    </dialog>
  )
}
