import {
  ArrowLeft,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  ExternalLink,
  FolderPlus,
  GitMerge,
  GitPullRequestClosed,
  GitPullRequestDraft,
  MessageSquare,
  RefreshCw
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { Pull, PullDetail, PullThread } from '../../shared/pulls'
import { MODES, type Bot, type Mode, type Provider, type Settings, type Summary } from '../../shared/types'
import { AgentPicker } from './components/chat/AgentPicker'
import { Composer } from './components/chat/Composer'
import { ago, errorMessage, folderName } from './lib/format'
import { Prose } from './components/chat/Prose'
import { Matrix } from './components/ui/Matrix'
import { ModelPicker } from './components/chat/ModelPicker'
import { ModePicker } from './components/chat/ModePicker'
import { blockers, groupOf, GROUPS, pullKey, reason, type PullGroup, type PullsState } from './lib/pulls'
import { rowState, useNow } from './components/sidebar/Sidebar'
import { allTargets, calledBot } from './lib/targets'
import { Totals } from './components/diffs/ChangesPanel'
import { t } from '../../shared/i18n'

type Props = {
  data: PullsState
  /** O PR escolhido; sem um, o primeiro da lista fica ao lado dela. */
  chosen?: string
  onChoose: (key: string | undefined) => void
  threads: Summary[]
  bots: Bot[]
  projects: string[]
  settings: Settings
  onOpen: (id: string) => void
  onAddProject: () => void
}

const ICON: Record<PullGroup, typeof CircleAlert> = {
  act: CircleAlert,
  asked: MessageSquare,
  ready: CircleCheck,
  waiting: CircleDashed,
  draft: GitPullRequestDraft,
  closed: GitPullRequestClosed
}

/** Os PRs da pessoa pelo que cada um precisa e, ao lado, o escolhido com os comentários e a caixa de pedido. */
export function CodeReview(props: Props) {
  const { data, chosen, onChoose } = props
  const { pulls, error, loading, refresh } = data
  const now = useNow()
  const groups = GROUPS.map(([group, title]) => ({
    group,
    title,
    list: (pulls ?? []).filter((pull) => groupOf(pull) === group).sort((a, b) => b.updatedAt - a.updatedAt)
  })).filter(({ list }) => list.length > 0)
  const order = groups.flatMap(({ list }) => list)
  const picked = order.find((pull) => pullKey(pull) === chosen)
  const shown = picked ?? order[0]

  if (!pulls) {
    return (
      <div className="inbox-empty">
        {error && !loading ? (
          <>
            <h2>{t('Could not read your pull requests')}</h2>
            <p className="review-problem">{error}</p>
            <button className="primary" onClick={refresh}>
              {t('Try again')}
            </button>
          </>
        ) : (
          <p className="review-loading" role="status">
            <Matrix /> {t('Looking for your pull requests')}
          </p>
        )}
      </div>
    )
  }
  if (!shown) {
    return (
      <div className="inbox-empty">
        <h2>{t('No pull requests of yours')}</h2>
        <p className="muted">{t('The ones you open and the ones that ask for your review appear here.')}</p>
        <button onClick={refresh} disabled={loading}>
          {t('Look again')}
        </button>
      </div>
    )
  }

  return (
    <div className={`review ${picked ? 'has-choice' : ''}`}>
      <div
        className="review-list"
        role="navigation"
        aria-label="Pull requests"
        onKeyDown={(event) => {
          const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
          if (!step) return
          event.preventDefault()
          const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('.pull')]
          rows[Math.max(0, Math.min(rows.length - 1, rows.indexOf(document.activeElement as HTMLElement) + step))]?.focus()
        }}
      >
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {groups.map(({ group, title, list }) => (
          <section key={group} aria-label={title}>
            <h2 className="group">
              {title} <span>{list.length}</span>
            </h2>
            {list.map((pull) => {
              const Icon = pull.state === 'merged' ? GitMerge : ICON[group]
              const key = pullKey(pull)
              return (
                <button
                  key={key}
                  className="pull"
                  aria-current={pull === shown || undefined}
                  onClick={() => onChoose(key)}
                >
                  <Icon className={`pull-icon is-${group}`} />
                  <span className="pull-title">{pull.title}</span>
                  <small className="pull-time">{ago(pull.updatedAt, now)}</small>
                  <span className="pull-why">
                    {reason(pull)}
                    <span>
                      {pull.repo.split('/')[1]} #{pull.number}
                    </span>
                  </span>
                </button>
              )
            })}
          </section>
        ))}
      </div>
      <Detail key={pullKey(shown)} {...props} pull={shown} now={now} />
    </div>
  )
}

/** Os já lidos aparecem na hora, enquanto são relidos. */
const details = new Map<string, PullDetail>()

function Detail({ pull, now, data, onChoose, threads, bots, projects, settings, onOpen, onAddProject }: Props & { pull: Pull; now: number }) {
  const { repo, number, title, branch, base, url, cwd, updatedAt, additions, deletions, author } = pull
  const key = pullKey(pull)
  const [detail, setDetail] = useState(details.get(key))
  const [error, setError] = useState<string>()
  /** Conversas tiradas do pedido ou postas nele; sem escolha, vão as que estão em aberto no código. */
  const [choices, setChoices] = useState<Record<string, boolean>>({})
  const [fill, setFill] = useState<{ text: string }>()
  const [provider, setProvider] = useState<Provider>(settings.provider)
  const [mode, setMode] = useState<Mode>(settings.mode)
  const [model, setModel] = useState(settings.model)

  // `data.at` muda quando a pessoa pede para atualizar.
  useEffect(() => {
    let stale = false
    window.ade.readPull({ repo, number }).then(
      (loaded) => {
        details.set(key, loaded)
        if (stale) return
        setDetail(loaded)
        setError(undefined)
      },
      (cause) => !stale && setError(errorMessage(cause))
    )
    return () => {
      stale = true
    }
  }, [key, repo, number, updatedAt, data.at])

  const targets = useMemo(
    () => allTargets(bots.filter((bot) => !bot.cwd || bot.cwd === cwd), threads, projects),
    [bots, threads, projects, cwd]
  )
  const open = detail?.threads.filter(({ resolved }) => !resolved) ?? []
  const resolved = detail?.threads.filter(({ resolved }) => resolved) ?? []
  const included = (thread: PullThread) => choices[thread.id] ?? (thread.path !== undefined && !thread.resolved)
  const going = detail?.threads.filter(included) ?? []
  const working = threads.filter((thread) => !thread.archived && thread.cwd === cwd && thread.branch === branch)
  const pending = blockers(pull)
  const isOpen = pull.state === 'open'

  const suggestions = [
    ...(open.some(({ path }) => path) ? [[t('Resolve comments'), t('Resolve the open comments on this PR. Check each one in the code before changing anything.')]] : []),
    ...(pull.checks === 'failing' ? [[t('Fix the CI'), t('Find out why the CI of this PR failed and fix it.')]] : []),
    ...(pull.conflict ? [[t('Resolve the conflict'), t('Resolve the conflict between this branch and {base}, keeping what both sides intended.', { base })]] : []),
    [t('Review'), t('Review this PR without changing anything. Look for what really breaks, and mention the file and line.')]
  ] as [string, string][]

  const comment = (thread: PullThread) => (
    <CommentThread
      key={thread.id}
      thread={thread}
      now={now}
      included={included(thread)}
      onInclude={cwd ? (value) => setChoices({ ...choices, [thread.id]: value }) : undefined}
    />
  )

  return (
    <article className="review-detail" aria-label={title}>
      <div className="review-scroll">
        <header>
          <button className="review-back" onClick={() => onChoose(undefined)}>
            <ArrowLeft /> Pull requests
          </button>
          <div className="review-title">
            <h2>{title}</h2>
            <button onClick={() => void window.ade.openOnGitHub(url)}>
              {t('Open on GitHub')} <ExternalLink />
            </button>
          </div>
          <p className="muted">
            {t('{pull}, by {author}.', { pull: `${repo} #${number}`, author })} <span className="review-branch">{branch}</span> {t('into')}{' '}
            <span className="review-branch">{base}</span>
          </p>
          <div className="review-facts">
            {isOpen && pending.length > 0 ? (
              pending.map((text) => (
                <span key={text} className="act">
                  <CircleAlert /> {text}
                </span>
              ))
            ) : (
              <span>{reason(pull)}</span>
            )}
            <span>
              <Totals additions={additions} deletions={deletions} />
            </span>
          </div>
        </header>
        {detail && detail.failing.length > 0 && (
          <section className="review-failing" aria-label={t('Failed checks')}>
            {t('CI failures:')}
            {detail.failing.map(({ name, url }) =>
              url?.startsWith('https://github.com/') ? (
                <button key={name} onClick={() => void window.ade.openOnGitHub(url)}>
                  {name} <ExternalLink />
                </button>
              ) : (
                <span key={name}>{name}</span>
              )
            )}
          </section>
        )}
        {working.length > 0 && (
          <section className="review-working">
            <h3>{t('Threads on this branch')}</h3>
            {working.map((thread) => {
              const [state, label] = rowState(thread, false)
              return (
                <button key={thread.id} onClick={() => onOpen(thread.id)}>
                  {state === 'running' && <Matrix />}
                  <span className="truncate">{thread.title}</span>
                  <small>{label ?? ago(thread.updatedAt, now)}</small>
                </button>
              )
            })}
          </section>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {!detail && !error && (
          <p className="review-loading" role="status">
            <Matrix /> {t('Reading the comments')}
          </p>
        )}
        {detail && (
          <>
            {detail.body.trim() && (
              <details className="review-body" open={detail.threads.length === 0}>
                <summary>{t('Description')}</summary>
                <Prose text={readable(detail.body)} />
              </details>
            )}
            <section className="review-comments">
              <h3>{open.length > 0 ? t('Comments') : t('No open comments')}</h3>
              {open.map(comment)}
              {resolved.length > 0 && (
                <details>
                  <summary>
                    {resolved.length} {resolved.length === 1 ? t('resolved conversation') : t('resolved conversations')}
                  </summary>
                  {resolved.map(comment)}
                </details>
              )}
            </section>
          </>
        )}
      </div>
      {isOpen && cwd && (
        <div className="review-dock">
          <div className="review-suggestions">
            {suggestions.map(([label, text]) => (
              <button key={label} title={text} onClick={() => setFill({ text })}>
                {label}
              </button>
            ))}
            {going.length > 0 && (
              <span className="muted">
                {going.length === 1 ? t('1 comment goes along') : t('{count} comments go along', { count: going.length })}
              </span>
            )}
          </div>
          <Composer
            draftKey={`pr-${key}`}
            status="idle"
            provider={provider}
            place={{ cwd }}
            targets={targets}
            fill={fill}
            autoFocus={false}
            sendingLabel={t('Preparing the PR branch…')}
            footer={<ModePicker provider={provider} mode={mode} onChange={setMode} />}
            picker={
              <span className="composer-pickers">
                <AgentPicker
                  value={provider}
                  onChange={(next) => {
                    setProvider(next)
                    setModel(undefined)
                    if (!MODES[next].includes(mode)) setMode('ask')
                  }}
                />
                <ModelPicker key={provider} provider={provider} chosen={model} bare onChange={setModel} />
              </span>
            }
            onSend={async (text, images, mentions) => {
              const { bot, cited } = calledBot(mentions, bots)
              const id = await window.ade.promptPull({
                repo,
                number,
                text,
                images,
                threads: going.map(({ id }) => id),
                mentions: cited,
                provider: bot?.provider ?? provider,
                mode: bot?.mode ?? mode,
                model: bot ? bot.model : model,
                botId: bot?.id
              })
              onOpen(id)
            }}
          />
        </div>
      )}
      {isOpen && !cwd && (
        <div className="review-dock review-missing">
          <p>{t('To ask an agent for something, add the {name} folder as a project.', { name: repo.split('/')[1]! })}</p>
          <button onClick={onAddProject}>
            <FolderPlus /> {t('Choose folder')}
          </button>
        </div>
      )}
    </article>
  )
}

type CommentProps = {
  thread: PullThread
  now: number
  included: boolean
  onInclude?: (value: boolean) => void
}

function CommentThread({ thread, now, included, onInclude }: CommentProps) {
  const { path, line, comments, verdict, url } = thread
  return (
    <div className="comment-thread" data-included={(onInclude && included) || undefined}>
      <div className="comment-head">
        <span className="truncate" title={path}>
          {path ? (line ? t('{file}, line {line}', { file: folderName(path), line }) : folderName(path)) : verdict ? t(VERDICT[verdict]) : t('General comment')}
        </span>
        <button className="icon" title={t('Open on GitHub')} onClick={() => void window.ade.openOnGitHub(url)}>
          <ExternalLink />
        </button>
        {onInclude && (
          <label>
            <input type="checkbox" checked={included} onChange={(event) => onInclude(event.target.checked)} />
            {t('Bring to the agent')}
          </label>
        )}
      </div>
      {comments.map(({ author, text, at }, index) => (
        <div key={index} className="comment">
          <p>
            <strong>{author}</strong> <small>{ago(at, now)}</small>
          </p>
          {text.trim() && <Prose text={readable(text)} />}
        </div>
      ))}
    </div>
  )
}

const VERDICT = { approved: 'Approved|review', changes: 'Requested changes' } as const

/** Tira as marcas de HTML que robôs deixam nos comentários, menos dentro de blocos de código. */
function readable(text: string): string {
  return text
    .split(/(```[\s\S]*?(?:```|$))/)
    .map((part, index) =>
      index % 2
        ? part
        : part
            .replace(/<!--[\s\S]*?-->/g, '')
            .replace(/<\/?(?:details|summary|sub|sup|br|p|div|span|img|a|h[1-6]|b|i|em|strong|picture|source|table|tbody|thead|tr|td|th|ul|ol|li|hr)\b[^>\n]*>/gi, ' ')
    )
    .join('')
    .trim()
}

/** O botão de atualizar, no topo da tela. */
export function RefreshPulls({ data: { loading, refresh } }: { data: PullsState }) {
  return (
    <button className="icon push" title={t('Refresh')} disabled={loading} aria-busy={loading} onClick={refresh}>
      <RefreshCw />
    </button>
  )
}
