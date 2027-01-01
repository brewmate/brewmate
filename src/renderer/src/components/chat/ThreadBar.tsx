import { ArrowRight, Check, CornerUpLeft, RotateCcw, ScanSearch } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Provider, Summary } from '../../../../shared/types'
import { AgentLogo } from '../AgentLogo'
import { AGENT } from '../../lib/agents'
import { errorMessage, IS_MAC } from '../../lib/format'
import { Working } from './Working'
import { t, type Label } from '../../../../shared/i18n'
import { Button } from '../ui/Button'

type Props = {
  summary: Summary
  /** Há mudanças que outro agente pode revisar. */
  reviewable: boolean
  /** A revisão aberta desta thread. */
  review?: Summary
  /** Numa revisão, a thread revisada. */
  reviewed?: Summary
  hasNext: boolean
  /** A ferramenta que o agente usa agora. */
  tool?: string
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
      {status === 'running' && <Working since={updatedAt} tool={props.tool} />}
      {canApply && (
        <Button
          disabled={busy || reviewed.status !== 'idle'}
          title={
            reviewed.status === 'idle'
              ? t('Sends the review to "{title}" and finishes this thread', { title: reviewed.title })
              : t('Wait for the agent to finish in the reviewed thread')
          }
          onClick={() => void run(async () => onOpen(await window.ade.applyReview(id)))}
        >
          <AgentLogo provider={reviewed.provider} /> {t('Send to {subject}', { subject: AGENT[reviewed.provider].subject })}
        </Button>
      )}
      {summary.askedBy && (
        <Button title={t('The thread that called this bot')} onClick={() => onOpen(summary.askedBy!)}>
          <CornerUpLeft /> {t('Original thread')}
        </Button>
      )}
      {canReview && reviewer && (
        <Button
          disabled={busy}
          title={
            reviewer === provider
              ? t('Codex is not installed: the reviewer is another agent of the same kind, which has not seen this thread')
              : t('{subject} reads your request and the changes, without changing anything', { subject: AGENT[reviewer].subject })
          }
          onClick={() => void run(() => window.ade.review(id))}
        >
          <AgentLogo provider={reviewer} /> {' '}
          {reviewer === provider
            ? t('Review with another {subject}', { subject: AGENT[reviewer].subject })
            : t('Review with {subject}', { subject: AGENT[reviewer].subject })}
        </Button>
      )}
      {review && (
        <Button title={review.title} onClick={() => onOpen(review.id)}>
          <ScanSearch /> {t(REVIEW[review.status])}
        </Button>
      )}
      {status === 'idle' &&
        !summary.asking &&
        (archived ? (
          <Button onClick={onReopen}>
            <RotateCcw /> {t('Reopen')}
          </Button>
        ) : (
          <Button title={t('Finish and go to the next one (Enter with an empty box)')} onClick={onConclude}>
            <Check /> {t('Finish')} <kbd>↵</kbd>
          </Button>
        ))}
      {hasNext && (
        <Button title={t('Go to the next one without finishing')} onClick={onNext}>
          {t('Next')} <ArrowRight /> <kbd>{IS_MAC ? '⌘J' : 'Ctrl J'}</kbd>
        </Button>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

const REVIEW: Record<Summary['status'], Label> = {
  running: 'Reviewing…',
  waiting: 'The review is waiting for you',
  idle: 'View review'
}
