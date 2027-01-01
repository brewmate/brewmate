import { ArrowUp, Check, FileText, MessageSquare, Mic, Plus, X } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { engineOf, type ImageAttachment, type Mention, type Place, type Prompt, type Provider, type SessionStatus } from '../../../../shared/types'
import { BotAvatar } from '../bots/BotAvatar'
import { errorMessage, IS_MAC } from '../../lib/format'
import { isImage, readImage } from '../../lib/images'
import { ProjectBadge } from '../ProjectBadge'
import { StopButton } from './StopButton'
import { VoiceBar } from './VoiceBar'
import { mention, tokenAt } from '../../lib/suggest'
import { citation, mentionsIn, targetKey, type Target } from '../../lib/targets'
import { useDraggedThread } from '../../lib/threadDrag'
import { useSuggestions } from '../../hooks/useSuggestions'
import { useVoice } from '../../hooks/useVoice'
import { t } from '../../../../shared/i18n'
import { Button, IconButton } from '../ui/Button'

const MAX_IMAGES = 8
/** Se o agente não reagir nesse tempo, dá para pedir de novo. */
const STOP_RETRY_MS = 8000
/** A partir de quantos segundos de fala o descarte pede confirmação. */
const LONG_DICTATION = 10

type Props = {
  status: SessionStatus
  provider: Provider
  /** Onde procurar arquivos e comandos. */
  place: Place
  /** Bots, threads e projetos que podem ser citados. */
  targets: Target[]
  /** O que fica à esquerda na linha de baixo. */
  footer?: ReactNode
  /** Seletor de modelo. */
  picker?: ReactNode
  prompt?: Prompt
  /** Se a promessa falhar, o texto continua na caixa e o erro aparece. */
  onSend: (text: string, images: ImageAttachment[], mentions: Mention[]) => unknown
  onStop?: () => void
  /** Enter com a caixa vazia. */
  onEmptyEnter?: () => void
  /** Identifica o rascunho, para recuperá-lo se o envio falhar ou a tela mudar. */
  draftKey: string
  /** Bloqueia o envio; o texto explica o motivo na própria caixa. */
  disabledReason?: string
  /** Um texto pronto para a caixa, ainda por enviar; cada objeto novo troca o que estiver escrito. */
  fill?: { text: string }
  autoFocus?: boolean
  /** Mostrado enquanto o envio demora. */
  sendingLabel?: string
}

type Draft = { text: string; images: ImageAttachment[]; picked?: Target[]; error?: string }
/** O que estava escrito em cada thread. */
const drafts = new Map<string, Draft>()

export function Composer({ status, provider, place, targets, footer, picker, prompt, onSend, onStop, onEmptyEnter, ...props }: Props) {
  const { draftKey, disabledReason, sendingLabel, fill, autoFocus = true } = props
  const [draft, setDraftState] = useState<Draft>(() => drafts.get(draftKey) ?? { text: '', images: [] })
  const [sending, setSending] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [caret, setCaret] = useState(0)
  const [active, setActive] = useState(0)
  /** O texto para o qual a pessoa fechou as sugestões. */
  const [dismissed, setDismissed] = useState<string>()
  const input = useRef<HTMLTextAreaElement>(null)
  const files = useRef<HTMLInputElement>(null)
  const listId = useId()
  const { text, images, error } = draft
  // Uma pergunta é respondida no cartão dela.
  const blocked = prompt?.kind === 'question' || disabledReason !== undefined
  const empty = !text.trim() && images.length === 0

  const latest = useRef(draft)
  const setDraft = (change: Partial<Draft>) => {
    latest.current = { ...latest.current, ...change }
    drafts.set(draftKey, latest.current)
    setDraftState(latest.current)
  }

  /** Perguntando se é para descartar o ditado, que segue ouvindo. */
  const [discarding, setDiscarding] = useState(false)
  /** O texto de antes do ditado, partido onde estava o cursor. */
  const spoken = useRef({ before: '', after: '', end: 0 })
  const voice = useVoice({
    onStart: () => {
      const at = input.current?.selectionStart ?? latest.current.text.length
      setDiscarding(false)
      spoken.current = { before: latest.current.text.slice(0, at), after: latest.current.text.slice(at), end: at }
      setDraft({ error: undefined })
      input.current?.focus()
    },
    onText: (said) => {
      const { before, after } = spoken.current
      const start = before + (said && before && !/\s$/.test(before) ? ' ' : '') + said
      spoken.current.end = start.length
      setDraft({ text: start + (said && after && !/^\s/.test(after) ? ' ' : '') + after })
    },
    onEnd: (error) => {
      if (error) setDraft({ error })
      const { end } = spoken.current
      requestAnimationFrame(() => {
        input.current?.focus()
        input.current?.setSelectionRange(end, end)
        setCaret(end)
      })
    },
    onCancel: () => {
      setDraft({ text: spoken.current.before + spoken.current.after })
      input.current?.focus()
    }
  })
  const dictating = voice.phase !== 'off'
  const discard = () => {
    if (voice.seconds >= LONG_DICTATION) setDiscarding(true)
    else voice.cancel()
  }

  const token = prompt || dictating || dismissed === text ? null : tokenAt(text, caret)
  const { suggestions, note } = useSuggestions(token, place, provider, targets)
  const chosen = Math.min(active, suggestions.length - 1)

  useLayoutEffect(() => {
    const element = input.current
    if (!element) return
    element.style.height = 'auto'
    element.style.height = `${element.scrollHeight}px`
    // No ditado, o texto novo fica à vista.
    if (dictating) element.scrollTop = element.scrollHeight
  }, [text])

  /** Troca um trecho do texto e deixa o cursor depois dele. */
  const insert = (value: string, start: number, end: number) => {
    const next = latest.current.text.slice(0, start) + value + latest.current.text.slice(end)
    setDraft({ text: next, error: undefined })
    setActive(0)
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.setSelectionRange(start + value.length, start + value.length)
      setCaret(start + value.length)
    })
  }

  useEffect(() => {
    if (fill) insert(fill.text, 0, latest.current.text.length)
  }, [fill])

  const pick = (index: number) => {
    const suggestion = suggestions[index]
    if (!token || !suggestion) return
    if (suggestion.target) setDraft({ picked: [...(latest.current.picked ?? []), suggestion.target] })
    insert(suggestion.value, token.start, caret)
  }

  /** Escreve onde está o cursor, separado do que vem antes. */
  const insertHere = (value: string) => {
    const at = input.current?.selectionStart ?? latest.current.text.length
    insert((at > 0 && !/\s/.test(latest.current.text[at - 1]!) ? ' ' : '') + value, at, at)
  }

  const draggedId = useDraggedThread()
  // Respondendo a um pedido, as citações não seguem com o texto.
  const citable =
    blocked || prompt || sending || dictating ? undefined : targets.find(({ ref }) => ref.kind === 'thread' && ref.id === draggedId)
  const [citing, setCiting] = useState(false)
  const cite = (target: Target) => {
    setCiting(false)
    setDraft({ picked: [...(latest.current.picked ?? []), target] })
    insertHere(citation(target.name))
  }

  const attach = async (list: File[]) => {
    const paths = list.filter((file) => !isImage(file)).map((file) => window.ade.pathOf(file))
    const mentions = paths.filter(Boolean).map(mention).join('')
    if (mentions) insertHere(mentions)
    const pictures = list.filter(isImage)
    if (pictures.length === 0) return
    try {
      const read = await Promise.all(pictures.map(readImage))
      const all = [...latest.current.images, ...read]
      setDraft({
        images: all.slice(0, MAX_IMAGES),
        error: all.length > MAX_IMAGES ? t('At most {max} images per message.', { max: MAX_IMAGES }) : undefined
      })
    } catch (cause) {
      setDraft({ error: errorMessage(cause) })
    }
  }

  useEffect(() => {
    if (!stopping) return
    if (status === 'idle') return setStopping(false)
    const timer = setTimeout(() => setStopping(false), STOP_RETRY_MS)
    return () => clearTimeout(timer)
  }, [stopping, status])

  const stop = () => {
    if (stopping || !onStop) return
    setStopping(true)
    onStop()
  }

  const send = async () => {
    const value = text.trim()
    if (empty || blocked || sending || dictating) return
    if (prompt && images.length > 0) {
      return setDraft({ error: t('Answer the request above before sending images.') })
    }
    setSending(true)
    setDraft({ error: undefined })
    try {
      await onSend(value, images, mentionsIn(value, draft.picked ?? [], targets))
      setDraft({ text: '', images: [], picked: [] })
      drafts.delete(draftKey)
    } catch (cause) {
      setDraft({ error: errorMessage(cause) })
    } finally {
      setSending(false)
    }
  }

  const placeholder = disabledReason ?? (blocked
    ? t('Answer the question above to continue')
    : prompt
      ? t('Write to deny and say what to do instead')
      : engineOf(provider) === 'claude'
        ? t('Ask for anything. @ calls a bot or mentions something, / opens commands')
        : t('Ask for anything. @ calls a bot or mentions something'))

  return (
    <div
      className={dictating ? 'composer dictating' : 'composer'}
      onDragOver={(event) => {
        if (citable) {
          event.preventDefault()
          event.dataTransfer.dropEffect = 'copy'
          return setCiting(true)
        }
        if (!blocked && event.dataTransfer.types.includes('Files')) event.preventDefault()
      }}
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setCiting(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        if (citable) return cite(citable)
        if (!blocked) void attach([...event.dataTransfer.files])
      }}
    >
      {citable && citing && <span className="composer-drop">{t('Mention in the message')}</span>}
      {token && (suggestions.length > 0 || note) && (
        <div className="suggestions">
          {note && <p>{note}</p>}
          <ul id={listId} role="listbox" aria-label={token.kind === 'file' ? t('Mention') : t('Commands')}>
            {suggestions.map(({ value, label, detail, target }, index) => (
              <li
                key={target ? targetKey(target) : value}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === chosen}
                onPointerMove={() => setActive(index)}
                // Antes do clique, para a caixa não perder o foco.
                onPointerDown={(event) => {
                  event.preventDefault()
                  pick(index)
                }}
              >
                {target ? <TargetIcon target={target} /> : token.kind === 'file' && <FileText />}
                <span>{label}</span>
                <small className="truncate">{detail}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
      {images.length > 0 && (
        <div className="attachments">
          {images.map(({ thumb }, index) => (
            <span key={index}>
              <img src={thumb} alt={t('Image {number}', { number: index + 1 })} />
              <Button
                title={t('Remove image')}
                aria-label={t('Remove image {number}', { number: index + 1 })}
                onClick={() => setDraft({ images: images.filter((_, position) => position !== index) })}
              >
                <X />
              </Button>
            </span>
          ))}
        </div>
      )}
      <div className="composer-input">
        <IconButton
          className="attach"
          title={t('Attach images or mention files')}
          label={t('Attach')}
          disabled={blocked || prompt !== undefined}
          onClick={() => files.current?.click()}
        >
          <Plus />
        </IconButton>
        <input
          ref={files}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            void attach([...(event.target.files ?? [])])
            event.target.value = ''
          }}
        />
        <textarea
          ref={input}
          autoFocus={autoFocus}
          rows={1}
          value={text}
          disabled={blocked}
          readOnly={sending || dictating}
          role="combobox"
          aria-expanded={suggestions.length > 0}
          aria-controls={listId}
          aria-activedescendant={suggestions.length > 0 ? `${listId}-${chosen}` : undefined}
          aria-label={t('Message')}
          placeholder={placeholder}
          onChange={(event) => {
            setDraft({ text: event.target.value, error: undefined })
            setCaret(event.target.selectionStart)
            setActive(0)
          }}
          onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
          onPaste={(event) => {
            const pasted = [...event.clipboardData.files]
            // Texto copiado de alguns programas traz também uma imagem dele.
            if (pasted.length === 0 || event.clipboardData.getData('text/plain')) return
            event.preventDefault()
            void attach(pasted)
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (dictating) {
              if (event.key === 'Escape') {
                event.stopPropagation()
                discard()
              } else if (event.key === 'Enter') {
                event.preventDefault()
                voice.finish()
              }
              return
            }
            if (suggestions.length > 0) {
              const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
              if (step) {
                event.preventDefault()
                return setActive((chosen + step + suggestions.length) % suggestions.length)
              }
              if (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey)) {
                event.preventDefault()
                return pick(chosen)
              }
            }
            if (event.key === 'Escape' && token) {
              event.stopPropagation()
              return setDismissed(text)
            }
            // Com um pedido na tela, Escape poderia ser lido como "negar": ali, só o botão para.
            if (event.key === 'Escape' && status === 'running' && !event.repeat) {
              event.stopPropagation()
              return stop()
            }
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              // Segurar a tecla não pode concluir várias threads em série.
              if (empty && !sending && !event.repeat) onEmptyEnter?.()
              void send()
            }
          }}
        />
        <span className="composer-send">
          {dictating ? (
            <>
              <IconButton type="button" label={t('Cancel (Esc)')} onClick={discard}>
                <X />
              </IconButton>
              <button type="button" className="round" title={t('Finish (Enter)')} disabled={voice.phase === 'finishing'} onClick={voice.finish}>
                <Check />
              </button>
            </>
          ) : (
            <>
              {IS_MAC && (
                <IconButton type="button" label={t('Dictate')} disabled={blocked || sending} onClick={voice.start}>
                  <Mic />
                </IconButton>
              )}
              {status !== 'idle' && empty ? (
                <StopButton stopping={stopping} onStop={stop} />
              ) : (
                <button
                  className="round"
                  title={prompt ? t('Deny and send') : t('Send')}
                  disabled={empty || blocked || sending}
                  onClick={() => void send()}
                >
                  <ArrowUp />
                </button>
              )}
            </>
          )}
        </span>
      </div>
      {error && (
        <p className="composer-message error" role="alert">
          {error}
        </p>
      )}
      {sending && sendingLabel && <p className="composer-message">{sendingLabel}</p>}
      {dictating ? (
        <VoiceBar
          voice={voice}
          onPicked={() => input.current?.focus()}
          discarding={discarding}
          onKeep={() => {
            setDiscarding(false)
            input.current?.focus()
          }}
        />
      ) : (
        <div className="composer-row">
          <span className="composer-footer truncate">{footer}</span>
          {picker}
        </div>
      )}
    </div>
  )
}

export function TargetIcon({ target: { ref, avatar } }: { target: Target }) {
  if (avatar) return <BotAvatar avatar={avatar} />
  if (ref.kind === 'project') return <ProjectBadge cwd={ref.cwd} />
  return <MessageSquare />
}
