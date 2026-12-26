import { ChevronRight } from 'lucide-react'
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ChatItem, Conversation } from '../../../../shared/types'
import { ChangedFilesCard } from './ChangedFilesCard'
import { describeSteps } from '../../lib/steps'
import { duration } from '../../lib/format'
import { Item } from './Item'
import { Matrix } from '../ui/Matrix'
import { t } from '../../../../shared/i18n'
import { useLanguage } from '../../i18n/useLanguage'

type Turn = { id: string; items: ChatItem[]; ms?: number }

/** Cada mensagem da pessoa abre um turno; `worked` fecha. */
function splitTurns(items: ChatItem[]): Turn[] {
  const turns: Turn[] = []
  for (const item of items) {
    const current = turns.at(-1)
    if (item.kind === 'worked' && current) current.ms = item.ms
    else if (item.kind === 'user' || !current || current.ms !== undefined) {
      turns.push({ id: item.id, items: [item] })
    } else current.items.push(item)
  }
  return turns
}

type Props = {
  conversation: Conversation
  /** Muda quando algo encaixado abaixo tira altura da thread. */
  dock: string
}

export function Timeline({ conversation, dock }: Props) {
  const scroller = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)

  // Acompanha o fim da thread, a menos que a pessoa tenha rolado para cima.
  useLayoutEffect(() => {
    const element = scroller.current
    if (element && pinned.current) element.scrollTop = element.scrollHeight
  }, [conversation, dock])

  // O mesmo quando a janela muda de tamanho.
  useEffect(() => {
    const element = scroller.current
    if (!element) return
    const observer = new ResizeObserver(() => {
      if (pinned.current) element.scrollTop = element.scrollHeight
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return (
    <div
      className="timeline"
      ref={scroller}
      onScroll={({ currentTarget: el }) => {
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60
      }}
    >
      <div className="column">
        {splitTurns(conversation.items).map((turn) => (
          <TurnView key={turn.id} turn={turn} />
        ))}
      </div>
    </div>
  )
}

type Tool = Extract<ChatItem, { kind: 'tool' }>

/** Passos seguidos viram uma linha só, que abre para mostrar cada um. */
function show(list: ChatItem[]) {
  const groups: ChatItem[][] = []
  for (const item of list) {
    const previous = groups.at(-1)
    if (item.kind === 'tool' && previous?.[0]?.kind === 'tool') previous.push(item)
    else groups.push([item])
  }
  return groups.map((group) =>
    group.length === 1 ? (
      <Item key={group[0]!.id} item={group[0]!} />
    ) : (
      <Steps key={group[0]!.id} tools={group as Tool[]} />
    )
  )
}

function Steps({ tools }: { tools: Tool[] }) {
  // Enquanto algo roda, a linha mostra o quê; os que já terminaram seguem resumidos.
  const running = tools.filter(({ status }) => status === 'running')
  const finished = tools.filter(({ status }) => status !== 'running')
  return (
    <>
      {finished.length > 0 && (
        <details className="steps">
          <summary>
            <Matrix mark="done" />
            <span className="truncate">{describeSteps(finished)}</span>
            <ChevronRight className="chevron" />
          </summary>
          <div className="steps-list">
            {finished.map((item) => (
              <Item key={item.id} item={item} />
            ))}
          </div>
        </details>
      )}
      {running.map((item) => (
        <Item key={item.id} item={item} />
      ))}
    </>
  )
}

/** Enquanto o agente escreve, só o turno dele muda; os outros ficam como estão. */
const sameTurn = ({ turn: a }: { turn: Turn }, { turn: b }: { turn: Turn }): boolean =>
  a.ms === b.ms && a.items.length === b.items.length && a.items.every((item, index) => item === b.items[index])

const TurnView = memo(function TurnView({ turn: { items, ms } }: { turn: Turn }) {
  useLanguage()
  const [expanded, setExpanded] = useState(false)

  // Terminado o turno, sobra a resposta final; os passos ficam recolhidos.
  const lastStep = items.findLastIndex(({ kind }) => kind === 'tool')
  if (ms === undefined || lastStep === -1) return show(items)
  const first = items[0]?.kind === 'user' ? 1 : 0
  const steps = items.slice(first, lastStep + 1)
  const updates = steps.filter((item) => item.kind === 'assistant' && item.text).length
  return (
    <>
      {show(items.slice(0, first))}
      <button className="worked" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {t('Worked for {time}', { time: duration(ms) })}
        {updates > 0 && `, ${updates === 1 ? t('1 update') : t('{count} updates', { count: updates })}`} <ChevronRight />
      </button>
      {expanded ? <div className="updates">{show(steps)}</div> : show(steps.filter(({ kind }) => kind === 'notice'))}
      {show(items.slice(lastStep + 1))}
      <ChangedFilesCard items={items} />
    </>
  )
}, sameTurn)
