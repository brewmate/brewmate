import { ChevronRight, CircleAlert, Info } from 'lucide-react'
import { memo, useContext, useState, type ReactNode } from 'react'
import type { ChatItem } from '../../../../shared/types'
import { avatarOf } from '../../../../shared/avatar'
import { BotAvatar } from '../bots/BotAvatar'
import { Button } from '../ui/Button'
import { Matrix } from '../ui/Matrix'
import { planOf } from '../../../../shared/documents'
import { PlanCard } from '../documents/PlanCard'
import { Prose } from './Prose'
import { ToolInput, ToolSummary } from './ToolInput'
import { splitRefs } from '../../lib/refs'
import { markOf, TOOL_LABEL } from '../../lib/tools'
import { Workspace } from '../../state/workspace'
import { t } from '../../../../shared/i18n'
import { useLanguage } from '../../i18n/useLanguage'

export const Item = memo(function Item({ item }: { item: ChatItem }) {
  useLanguage()
  const { runCode, arrivingId } = useContext(Workspace)
  switch (item.kind) {
    case 'user':
      return (
        <div className="user">
          {item.thumbs && (
            <span className="thumbs">
              {item.thumbs.map((thumb, index) => (
                <img key={index} src={thumb} alt={t('Image {number}', { number: index + 1 })} />
              ))}
            </span>
          )}
          {item.text && (
            <div className="user-text">
              <UserText text={item.text} />
            </div>
          )}
        </div>
      )
    case 'assistant':
      return item.text ? <Prose text={item.text} onRun={runCode} arriving={item.id === arrivingId} /> : null
    case 'notice':
      return <Notice level={item.level}>{item.text}</Notice>
    case 'bot':
      return <BotReply item={item} />
    case 'worked':
      return null
    case 'tool': {
      const label = TOOL_LABEL[item.name]?.[item.status]
      const plan = planOf(item.name, item.input)
      return (
        <details className={`tool ${item.status} ${item.parentId ? 'nested' : ''}`}>
          <summary>
            <Matrix mark={item.status === 'error' ? 'failed' : markOf(item.name)} still={item.status !== 'running'} />
            <span className="tool-name">{label ? t(label) : item.name}</span>
            <ToolSummary input={item.input} />
            {item.status === 'running' && <span className="visually-hidden">{t('in progress')}</span>}
            {item.status === 'error' && <span className="tool-status">{t('not completed')}</span>}
            <ChevronRight className="chevron" />
          </summary>
          <div className="panel">
            {plan ? <PlanCard id={item.id} text={plan} /> : <ToolInput name={item.name} input={item.input} />}
            {item.result && <pre className="result">{item.result}</pre>}
          </div>
        </details>
      )
    }
  }
})

function Notice({ level, children }: { level: 'info' | 'error'; children: ReactNode }) {
  return (
    <p className={`notice ${level}`}>
      {level === 'error' ? <CircleAlert /> : <Info />}
      <span>{children}</span>
    </p>
  )
}

/** A vez de um bot chamado com `@`. */
function BotReply({ item }: { item: Extract<ChatItem, { kind: 'bot' }> }) {
  const { openThread, botWaiting, bots, runCode } = useContext(Workspace)
  const { name, status, text, threadId, botId } = item
  const running = status === 'running'
  return (
    <section className="bot-reply" aria-label={t('Answer from {name}', { name })}>
      <header>
        <BotAvatar avatar={avatarOf(bots.find(({ id }) => id === botId) ?? { id: botId })} />
        <strong>{name}</strong>
        {running && (botWaiting ? <span className="bot-waiting">{t('Needs you')}</span> : <Matrix />)}
        <Button variant={running && botWaiting ? 'primary' : 'default'} onClick={() => openThread(threadId)}>
          {running ? (botWaiting ? t('Answer') : t('Follow')) : t('View thread')}
        </Button>
      </header>
      {text && <Prose text={text} onRun={runCode} arriving={running} />}
      {status === 'error' && <Notice level="error">{t('{name} stopped before finishing the answer.', { name })}</Notice>}
    </section>
  )
}

const LONG_CHARS = 700
const LONG_LINES = 12

/** Uma mensagem longa aparece recolhida, para não empurrar a resposta para longe. */
function UserText({ text }: { text: string }) {
  const { bots } = useContext(Workspace)
  const [open, setOpen] = useState(false)
  const parts = splitRefs(text, bots.map(({ name }) => name)).map(({ text, ref }, index) =>
    ref ? (
      <span key={index} className={`ref ${ref}`}>
        {text}
      </span>
    ) : (
      text
    )
  )
  if (text.length <= LONG_CHARS && text.split('\n').length <= LONG_LINES) return parts
  return (
    <>
      <div className={open ? '' : 'user-clamped'}>{parts}</div>
      <button className="user-more" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? t('Show less') : t('Show all')}
      </button>
    </>
  )
}
