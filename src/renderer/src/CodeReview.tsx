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
import { AgentPicker } from './AgentPicker'
import { Composer } from './Composer'
import { ago, errorMessage } from './format'
import { Prose } from './Prose'
import { Matrix } from './Matrix'
import { ModelPicker } from './ModelPicker'
import { ModePicker } from './ModePicker'
import { blockers, groupOf, GROUPS, pullKey, reason, type PullGroup, type PullsState } from './pulls'
import { rowState, useNow } from './Sidebar'
import { allTargets, calledBot } from './targets'
import { Totals } from './ChangesPanel'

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
            <h2>Não deu para ler os seus pull requests</h2>
            <p className="review-problem">{error}</p>
            <button className="primary" onClick={refresh}>
              Tentar de novo
            </button>
          </>
        ) : (
          <p className="review-loading" role="status">
            <Matrix /> Buscando os seus pull requests
          </p>
        )}
      </div>
    )
  }
  if (!shown) {
    return (
      <div className="inbox-empty">
        <h2>Nenhum pull request seu</h2>
        <p className="muted">Os que você abrir e os que pedirem a sua revisão aparecem aqui.</p>
        <button onClick={refresh} disabled={loading}>
          Buscar de novo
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
    ...(open.some(({ path }) => path) ? [['Resolver comentários', 'Resolva os comentários em aberto deste PR. Confira cada um no código antes de mudar.']] : []),
    ...(pull.checks === 'failing' ? [['Corrigir o CI', 'Descubra por que o CI deste PR falhou e corrija.']] : []),
    ...(pull.conflict ? [['Resolver o conflito', `Resolva o conflito desta branch com ${base}, mantendo o que os dois lados queriam.`]] : []),
    ['Revisar', 'Revise este PR sem alterar nada. Procure o que quebra de verdade e cite arquivo e linha.']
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
              Abrir no GitHub <ExternalLink />
            </button>
          </div>
          <p className="muted">
            {repo} #{number}, de {author}. <span className="review-branch">{branch}</span> para{' '}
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
          <section className="review-failing" aria-label="Verificações que falharam">
            Falhou no CI:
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
            <h3>Threads nesta branch</h3>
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
            <Matrix /> Lendo os comentários
          </p>
        )}
        {detail && (
          <>
            {detail.body.trim() && (
              <details className="review-body" open={detail.threads.length === 0}>
                <summary>Descrição</summary>
                <Prose text={readable(detail.body)} />
              </details>
            )}
            <section className="review-comments">
              <h3>{open.length > 0 ? 'Comentários' : 'Nenhum comentário em aberto'}</h3>
              {open.map(comment)}
              {resolved.length > 0 && (
                <details>
                  <summary>
                    {resolved.length} {resolved.length === 1 ? 'conversa resolvida' : 'conversas resolvidas'}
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
                {going.length} {going.length === 1 ? 'comentário vai' : 'comentários vão'} junto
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
            sendingLabel="Preparando a branch do PR…"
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
          <p>Para pedir algo a um agente, adicione a pasta de {repo.split('/')[1]} como projeto.</p>
          <button onClick={onAddProject}>
            <FolderPlus /> Escolher pasta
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
          {path ? `${path.split('/').at(-1)}${line ? `, linha ${line}` : ''}` : verdict ? VERDICT[verdict] : 'Comentário geral'}
        </span>
        <button className="icon" title="Abrir no GitHub" onClick={() => void window.ade.openOnGitHub(url)}>
          <ExternalLink />
        </button>
        {onInclude && (
          <label>
            <input type="checkbox" checked={included} onChange={(event) => onInclude(event.target.checked)} />
            Levar ao agente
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

const VERDICT = { approved: 'Aprovou', changes: 'Pediu mudanças' }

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
    <button className="icon push" title="Atualizar" disabled={loading} aria-busy={loading} onClick={refresh}>
      <RefreshCw />
    </button>
  )
}
