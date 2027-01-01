import { ChevronDown, Ellipsis, ShieldQuestionMark } from 'lucide-react'
import { useContext, useState } from 'react'
import type { Prompt, PromptAnswer } from '../../../../shared/types'
import { AGENT, ProviderContext } from '../../lib/agents'
import { planOf } from '../../../../shared/documents'
import { PlanCard } from '../documents/PlanCard'
import { ToolInput } from './ToolInput'
import { t, type Label } from '../../../../shared/i18n'
import { Button } from '../ui/Button'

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

const ACTION: Record<string, Label> = {
  Bash: 'run this command',
  Edit: 'edit this file',
  Write: 'write this file',
  WebFetch: 'open this page',
  ExitPlanMode: 'follow this plan',
  Patch: 'change these files',
  Network: 'access the network',
  Permissions: 'have extra permissions'
}

function Approval({ prompt, total, onAnswer }: Props<'approval'>) {
  const [open, setOpen] = useState(true)
  const [more, setMore] = useState(false)
  const { subject } = AGENT[useContext(ProviderContext)]
  const action = ACTION[prompt.toolName]
  const plan = planOf(prompt.toolName, prompt.input)
  // Em edições a descrição é só o nome do arquivo, que já aparece no diff.
  const description = ['Edit', 'Write'].includes(prompt.toolName) ? undefined : prompt.description
  return (
    <section className="prompt" aria-label={t('Approval request')}>
      <h2>
        <button className="prompt-title" aria-expanded={open} onClick={() => setOpen(!open)}>
          <ShieldQuestionMark />
          <span>
            {t('{subject} wants to {action}', { subject, action: action ? t(action) : t('use {tool}', { tool: prompt.toolName }) })}
          </span>
          {total > 1 && <span className="muted">{t('{count} more waiting', { count: total - 1 })}</span>}
          <ChevronDown />
        </button>
      </h2>
      {open && (
        <>
          {description && <p>{description}</p>}
          {prompt.reason && <p className="reason">{prompt.reason}</p>}
          <div className={`prompt-body ${plan ? '' : 'panel'}`}>
            {plan ? (
              <PlanCard id={prompt.id} text={plan} />
            ) : (
              <ToolInput name={prompt.toolName} input={prompt.input} />
            )}
          </div>
          <div className="actions">
            <Button onClick={() => onAnswer({ type: 'deny' })}>{t('Deny')}</Button>
            <Button variant="primary" onClick={() => onAnswer({ type: 'allow' })}>
              {plan ? t('Follow the plan') : t('Allow')}
            </Button>
            {prompt.sessionGrant && (
              <button
                className="more"
                title={t('More options')}
                aria-label={t('More options')}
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
                {t('Allows')} <code>{prompt.sessionGrant}</code>
              </p>
              <Button onClick={() => onAnswer({ type: 'allowSession' })}>
                {t('Allow in this thread')}
              </Button>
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
    <section className="prompt" aria-label={t('Question from {subject}', { subject })}>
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
              aria-label={t('Another answer: {question}', { question })}
              placeholder={t('Another answer')}
              onChange={(event) => {
                setOther({ ...other, [question]: event.target.value })
                if (!multiSelect) setPicked({ ...picked, [question]: [] })
              }}
            />
          </fieldset>
        ))}
      </div>
      <div className="actions">
        {total > 1 && <span className="muted">{t('{count} more waiting', { count: total - 1 })}</span>}
        <Button onClick={() => onAnswer({ type: 'deny' })}>{t('Skip')}</Button>
        <Button
          variant="primary"
          disabled={!complete}
          onClick={() => onAnswer({ type: 'answers', answers })}
        >
          {t('Answer')}
        </Button>
      </div>
    </section>
  )
}
