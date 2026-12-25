import { ChevronRight, CircleAlert, FilePen, FileText, Globe, Info, ListTodo, MessageCircleQuestionMark, Search, SquareTerminal, Wrench } from 'lucide-react'
import { memo, useContext, useState, type ReactNode } from 'react'
import type { ChatItem } from '@brewmate/contracts/types'
import { avatarOf } from '@brewmate/contracts/avatar'
import { BotAvatar } from '../bots/BotAvatar'
import { Matrix } from '../ui/Matrix'
import { Prose } from './Prose'
import { ToolInput, ToolSummary } from './ToolInput'
import { Workspace } from '../../state/workspace'
import { t, type Label } from '../../../../shared/i18n'
import { useLanguage } from '../../i18n/useLanguage'

type ToolStatus = Extract<ChatItem, { kind: 'tool' }>['status']

const verb = (running: Label, done: Label, error: Label): Record<ToolStatus, Label> => ({ running, done, error })
const EDIT = verb('Editing', 'Edited', 'Edit')
const SEARCH = verb('Searching', 'Searched', 'Search')

/** O que cada ferramenta faz; as outras aparecem com o próprio nome. */
const TOOL_LABEL: Record<string, Record<ToolStatus, Label>> = {
  Bash: verb('Running', 'Ran', 'Run'),
  Edit: EDIT,
  NotebookEdit: EDIT,
  Patch: EDIT,
  Write: verb('Writing', 'Wrote', 'Write'),
  Read: verb('Reading', 'Read|past', 'Read'),
  Grep: SEARCH,
  Glob: SEARCH,
  WebSearch: verb('Searching the web', 'Searched the web', 'Search the web'),
  WebFetch: verb('Opening', 'Opened', 'Open'),
  ExitPlanMode: verb('Proposing a plan', 'Proposed a plan', 'Propose a plan'),
  AskUserQuestion: verb('Asking', 'Asked', 'Ask')
}

const TOOL_ICON: Record<string, typeof Wrench> = {
  Bash: SquareTerminal,
  Edit: FilePen,
  NotebookEdit: FilePen,
  Write: FilePen,
  Patch: FilePen,
  Read: FileText,
  Grep: Search,
  Glob: Search,
  WebFetch: Globe,
  WebSearch: Globe,
  ExitPlanMode: ListTodo,
  AskUserQuestion: MessageCircleQuestionMark
}

export const Item = memo(function Item({ item }: { item: ChatItem }) {
  useLanguage()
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
      return item.text ? <Prose text={item.text} /> : null
    case 'notice':
      return <Notice level={item.level}>{item.text}</Notice>
    case 'bot':
      return <BotReply item={item} />
    case 'worked':
      return null
    case 'tool': {
      const Icon = TOOL_ICON[item.name] ?? Wrench
      const label = TOOL_LABEL[item.name]?.[item.status]
      return (
        <details className={`tool ${item.status} ${item.parentId ? 'nested' : ''}`}>
          <summary>
            {item.status === 'running' ? <Matrix /> : <Icon />}
            <span className="tool-name">{label ? t(label) : item.name}</span>
            <ToolSummary input={item.input} />
            {item.status === 'running' && <span className="visually-hidden">{t('in progress')}</span>}
            {item.status === 'error' && <span className="tool-status">{t('not completed')}</span>}
            <ChevronRight className="chevron" />
          </summary>
          <div className="panel">
            <ToolInput name={item.name} input={item.input} />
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
  const { openThread, botWaiting, bots } = useContext(Workspace)
  const { name, status, text, threadId, botId } = item
  const running = status === 'running'
  return (
    <section className="bot-reply" aria-label={t('Answer from {name}', { name })}>
      <header>
        <BotAvatar avatar={avatarOf(bots.find(({ id }) => id === botId) ?? { id: botId })} />
        <strong>{name}</strong>
        {running && (botWaiting ? <span className="bot-waiting">{t('Needs you')}</span> : <Matrix />)}
        <button className={running && botWaiting ? 'primary' : ''} onClick={() => openThread(threadId)}>
          {running ? (botWaiting ? t('Answer') : t('Follow')) : t('View thread')}
        </button>
      </header>
      {text && <Prose text={text} />}
      {status === 'error' && <Notice level="error">{t('{name} stopped before finishing the answer.', { name })}</Notice>}
    </section>
  )
}

const LONG_CHARS = 700
const LONG_LINES = 12

/** Uma mensagem longa aparece recolhida, para não empurrar a resposta para longe. */
function UserText({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  if (text.length <= LONG_CHARS && text.split('\n').length <= LONG_LINES) return text
  return (
    <>
      <div className={open ? '' : 'user-clamped'}>{text}</div>
      <button className="user-more" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? t('Show less') : t('Show all')}
      </button>
    </>
  )
}
