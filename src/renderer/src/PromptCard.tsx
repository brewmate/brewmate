import { ChevronDown, Ellipsis, ShieldQuestionMark } from 'lucide-react'
import { useContext, useState } from 'react'
import type { Prompt, PromptAnswer } from '../../shared/types'
import { AGENT, ProviderContext } from './agents'
import { Prose } from './Prose'
import { ToolInput } from './ToolInput'

type CardProps = {
  conversationId: string
  prompt: Prompt
  /** Pedidos à espera, contando este. */
  total: number
}

/** O pedido da vez, encaixado acima da caixa de texto. */
export function PromptCard({ conversationId, prompt, total }: CardProps) {
  const answer = (value: PromptAnswer) =>
    void window.ade.answer(conversationId, prompt.id, value)
  return prompt.kind === 'approval' ? (
    <Approval prompt={prompt} total={total} onAnswer={answer} />
  ) : (
    <Questions prompt={prompt} total={total} onAnswer={answer} />
  )
}

type Props<K extends Prompt['kind']> = {
  prompt: Extract<Prompt, { kind: K }>
  total: number
  onAnswer: (answer: PromptAnswer) => void
}

const ACTION: Record<string, string> = {
  Bash: 'rodar este comando',
  Edit: 'editar este arquivo',
  Write: 'escrever este arquivo',
  WebFetch: 'acessar esta página',
  ExitPlanMode: 'seguir este plano',
  Patch: 'alterar estes arquivos',
  Network: 'acessar a rede',
  Permissions: 'ter permissões extras'
}

function Approval({ prompt, total, onAnswer }: Props<'approval'>) {
  const [open, setOpen] = useState(true)
  const [more, setMore] = useState(false)
  const { subject } = AGENT[useContext(ProviderContext)]
  const plan = prompt.toolName === 'ExitPlanMode' && prompt.input.plan
  // Em edições a descrição é só o nome do arquivo, que já aparece no diff.
  const description = ['Edit', 'Write'].includes(prompt.toolName) ? undefined : prompt.description
  return (
    <section className="prompt" aria-label="Pedido de aprovação">
      <h2>
        <button className="prompt-title" aria-expanded={open} onClick={() => setOpen(!open)}>
          <ShieldQuestionMark />
          <span>
            O {subject} quer {ACTION[prompt.toolName] ?? `usar ${prompt.toolName}`}
          </span>
          {total > 1 && <span className="muted">mais {total - 1} à espera</span>}
          <ChevronDown />
        </button>
      </h2>
      {open && (
        <>
          {description && <p>{description}</p>}
          {prompt.reason && <p className="reason">{prompt.reason}</p>}
          <div className={`prompt-body ${plan ? '' : 'panel'}`}>
            {typeof plan === 'string' ? (
              <Prose text={plan} />
            ) : (
              <ToolInput name={prompt.toolName} input={prompt.input} />
            )}
          </div>
          <div className="actions">
            <button onClick={() => onAnswer({ type: 'deny' })}>Negar</button>
            <button className="primary" onClick={() => onAnswer({ type: 'allow' })}>
              {plan ? 'Seguir o plano' : 'Permitir'}
            </button>
            {prompt.sessionGrant && (
              <button
                className="more"
                title="Mais opções"
                aria-label="Mais opções"
                aria-expanded={more}
                onClick={() => setMore(!more)}
              >
                <Ellipsis />
              </button>
            )}
          </div>
          {more && prompt.sessionGrant && (
            <div className="actions grant">
              <p>
                Libera <code>{prompt.sessionGrant}</code>
              </p>
              <button onClick={() => onAnswer({ type: 'allowSession' })}>
                Permitir nesta thread
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}

function Questions({ prompt, total, onAnswer }: Props<'question'>) {
  const [picked, setPicked] = useState<Record<string, string[]>>({})
  const [other, setOther] = useState<Record<string, string>>({})
  const { subject } = AGENT[useContext(ProviderContext)]

  const answers = Object.fromEntries(
    prompt.questions.map(({ question }) => [
      question,
      [...(picked[question] ?? []), other[question]?.trim()].filter(Boolean).join(', ')
    ])
  )
  const complete = Object.values(answers).every(Boolean)

  return (
    <section className="prompt" aria-label={`Pergunta do ${subject}`}>
      <div className="prompt-questions">
        {prompt.questions.map(({ question, options, multiSelect }) => (
          <fieldset key={question}>
            <legend>{question}</legend>
            {options.map(({ label, description }) => {
              const current = picked[question] ?? []
              return (
                <label key={label} className="option">
                  <input
                    type={multiSelect ? 'checkbox' : 'radio'}
                    name={question}
                    checked={current.includes(label)}
                    onChange={(event) => {
                      const next = !multiSelect
                        ? [label]
                        : event.target.checked
                          ? [...current, label]
                          : current.filter((entry) => entry !== label)
                      setPicked({ ...picked, [question]: next })
                      if (!multiSelect) setOther({ ...other, [question]: '' })
                    }}
                  />
                  <span>
                    {label}
                    {description && <small>{description}</small>}
                  </span>
                </label>
              )
            })}
            <input
              value={other[question] ?? ''}
              aria-label={`Outra resposta: ${question}`}
              placeholder="Outra resposta"
              onChange={(event) => {
                setOther({ ...other, [question]: event.target.value })
                if (!multiSelect) setPicked({ ...picked, [question]: [] })
              }}
            />
          </fieldset>
        ))}
      </div>
      <div className="actions">
        {total > 1 && <span className="muted">mais {total - 1} à espera</span>}
        <button onClick={() => onAnswer({ type: 'deny' })}>Não responder</button>
        <button
          className="primary"
          disabled={!complete}
          onClick={() => onAnswer({ type: 'answers', answers })}
        >
          Responder
        </button>
      </div>
    </section>
  )
}
