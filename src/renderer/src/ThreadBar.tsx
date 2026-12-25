import { ArrowRight, Check, CornerUpLeft, RotateCcw, ScanSearch } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Provider, Summary } from '../../shared/types'
import { AgentLogo } from './AgentLogo'
import { AGENT } from './agents'
import { errorMessage, IS_MAC } from './format'
import { Working } from './Working'

type Props = {
  summary: Summary
  /** Há mudanças que outro agente pode revisar. */
  reviewable: boolean
  /** A revisão aberta desta thread. */
  review?: Summary
  /** Numa revisão, a thread revisada. */
  reviewed?: Summary
  hasNext: boolean
  onOpen: (id: string) => void
  onConclude: () => void
  onReopen: () => void
  onNext: () => void
}

/** Logo acima da caixa de mensagem: revisar, fechar esta thread e seguir para a próxima. */
export function ThreadBar(props: Props) {
  const { summary, reviewable, review, reviewed, hasNext, onOpen, onConclude, onReopen, onNext } = props
  const { id, provider, status, archived, failed, updatedAt } = summary
  const [reviewer, setReviewer] = useState<Provider>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  const canReview = status === 'idle' && !archived && reviewable && !summary.reviewOf && !summary.askedBy && !summary.asking && !review
  useEffect(() => {
    // Relido a cada vez: a pessoa pode ter instalado o outro agente com o app aberto.
    if (canReview) window.ade.reviewer(id).then(setReviewer, () => setReviewer(undefined))
  }, [id, canReview])

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true)
    setError(undefined)
    try {
      await action()
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  const canApply = status === 'idle' && !archived && !failed && reviewed
  if (status === 'waiting' && !hasNext) return null
  return (
    <div className="thread-bar">
      {status === 'running' && <Working since={updatedAt} />}
      {canApply && (
        <button
          disabled={busy || reviewed.status !== 'idle'}
          title={
            reviewed.status === 'idle'
              ? `Manda a revisão para "${reviewed.title}" e conclui esta thread`
              : 'Espere o agente terminar na thread revisada'
          }
          onClick={() => void run(async () => onOpen(await window.ade.applyReview(id)))}
        >
          <AgentLogo provider={reviewed.provider} /> Enviar ao {AGENT[reviewed.provider].subject}
        </button>
      )}
      {summary.askedBy && (
        <button title="A thread que chamou este bot" onClick={() => onOpen(summary.askedBy!)}>
          <CornerUpLeft /> Thread de origem
        </button>
      )}
      {canReview && reviewer && (
        <button
          disabled={busy}
          title={
            reviewer === provider
              ? 'O Codex não está instalado: quem revisa é outro agente do mesmo tipo, que não viu esta thread'
              : `O ${AGENT[reviewer].subject} lê o seu pedido e as mudanças, sem alterar nada`
          }
          onClick={() => void run(() => window.ade.review(id))}
        >
          <AgentLogo provider={reviewer} /> Revisar com {reviewer === provider ? 'outro' : 'o'} {AGENT[reviewer].subject}
        </button>
      )}
      {review && (
        <button title={review.title} onClick={() => onOpen(review.id)}>
          <ScanSearch /> {REVIEW[review.status]}
        </button>
      )}
      {status === 'idle' &&
        !summary.asking &&
        (archived ? (
          <button onClick={onReopen}>
            <RotateCcw /> Reabrir
          </button>
        ) : (
          <button title="Concluir e ir para a próxima (Enter com a caixa vazia)" onClick={onConclude}>
            <Check /> Concluir <kbd>↵</kbd>
          </button>
        ))}
      {hasNext && (
        <button title="Ir para a próxima sem concluir" onClick={onNext}>
          Próxima <ArrowRight /> <kbd>{IS_MAC ? '⌘J' : 'Ctrl J'}</kbd>
        </button>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

const REVIEW: Record<Summary['status'], string> = {
  running: 'Revisando…',
  waiting: 'Revisão espera você',
  idle: 'Ver revisão'
}
