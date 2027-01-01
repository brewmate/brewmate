import { useEffect, useId, useRef } from 'react'
import { addQuestion, dropQuestion, useQuestion, type Shown } from '../../lib/questions'
import { t } from '../../../../shared/i18n'
import { Button } from '../ui/Button'

/** As perguntas do processo principal e os avisos da tela, um por vez. */
export function Questions() {
  const first = useQuestion()
  useEffect(() => window.ade.onQuestion(addQuestion), [])
  if (!first) return null
  return (
    <QuestionDialog
      key={first.id}
      question={first}
      onAnswer={(yes) => {
        if (first.confirm) window.ade.answerQuestion(first.id, yes)
        dropQuestion(first.id)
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
        <Button ref={safe} type="button" onClick={() => dialog.current?.close()}>
          {confirm ? t('Cancel') : t('Got it')}
        </Button>
        {confirm && (
          <Button
            type="button"
            variant={danger ? 'danger' : 'primary'}
            onClick={() => {
              yes.current = true
              dialog.current?.close()
            }}
          >
            {confirm}
          </Button>
        )}
      </footer>
    </dialog>
  )
}
