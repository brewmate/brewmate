import { ChevronRight, CircleAlert, FilePen, FileText, Globe, Info, ListTodo, MessageCircleQuestionMark, Search, SquareTerminal, Wrench } from 'lucide-react'
import { memo, useContext, useState, type ReactNode } from 'react'
import type { ChatItem } from '../../shared/types'
import { avatarOf } from '../../shared/avatar'
import { BotAvatar } from './BotAvatar'
import { Matrix } from './Matrix'
import { Prose } from './Prose'
import { ToolInput, ToolSummary } from './ToolInput'
import { Workspace } from './workspace'

type ToolStatus = Extract<ChatItem, { kind: 'tool' }>['status']

const verb = (running: string, done: string, error: string): Record<ToolStatus, string> => ({ running, done, error })
const EDIT = verb('Editando', 'Editou', 'Editar')
const SEARCH = verb('Buscando', 'Buscou', 'Buscar')

/** O que cada ferramenta faz; as outras aparecem com o próprio nome. */
const TOOL_LABEL: Record<string, Record<ToolStatus, string>> = {
  Bash: verb('Rodando', 'Rodou', 'Rodar'),
  Edit: EDIT,
  NotebookEdit: EDIT,
  Patch: EDIT,
  Write: verb('Escrevendo', 'Escreveu', 'Escrever'),
  Read: verb('Lendo', 'Leu', 'Ler'),
  Grep: SEARCH,
  Glob: SEARCH,
  WebSearch: verb('Buscando na web', 'Buscou na web', 'Buscar na web'),
  WebFetch: verb('Acessando', 'Acessou', 'Acessar'),
  ExitPlanMode: verb('Propondo um plano', 'Propôs um plano', 'Propor um plano'),
  AskUserQuestion: verb('Perguntando', 'Perguntou', 'Perguntar')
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
  switch (item.kind) {
    case 'user':
      return (
        <div className="user">
          {item.thumbs && (
            <span className="thumbs">
              {item.thumbs.map((thumb, index) => (
                <img key={index} src={thumb} alt={`Imagem ${index + 1}`} />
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
      return (
        <details className={`tool ${item.status} ${item.parentId ? 'nested' : ''}`}>
          <summary>
            {item.status === 'running' ? <Matrix /> : <Icon />}
            <span className="tool-name">{TOOL_LABEL[item.name]?.[item.status] ?? item.name}</span>
            <ToolSummary input={item.input} />
            {item.status === 'running' && <span className="visually-hidden">em andamento</span>}
            {item.status === 'error' && <span className="tool-status">não concluído</span>}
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
    <section className="bot-reply" aria-label={`Resposta de ${name}`}>
      <header>
        <BotAvatar avatar={avatarOf(bots.find(({ id }) => id === botId) ?? { id: botId })} />
        <strong>{name}</strong>
        {running && (botWaiting ? <span className="bot-waiting">Precisa de você</span> : <Matrix />)}
        <button className={running && botWaiting ? 'primary' : ''} onClick={() => openThread(threadId)}>
          {running ? (botWaiting ? 'Responder' : 'Acompanhar') : 'Ver thread'}
        </button>
      </header>
      {text && <Prose text={text} />}
      {status === 'error' && <Notice level="error">{name} parou sem terminar a resposta.</Notice>}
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
        {open ? 'Mostrar menos' : 'Mostrar tudo'}
      </button>
    </>
  )
}
