import { ChevronRight, MessageSquarePlus, Trash2, X } from 'lucide-react'
import { Fragment, useEffect, useState } from 'react'
import type { Changes, DiffLine, FileChange, FileDiff, FileStatus } from '../../shared/changes'
import type { SessionStatus } from '../../shared/types'
import type { LineComment } from './comments'
import { errorMessage } from './format'
import { Publish } from './Publish'

export function Totals({ additions, deletions }: { additions: number; deletions: number }) {
  return (
    <span className="totals">
      <span className="added">+{additions}</span>
      <span className="removed">−{deletions}</span>
    </span>
  )
}

const STATUS: Record<FileStatus, [string, string]> = {
  added: ['A', 'Adicionado'],
  modified: ['M', 'Modificado'],
  deleted: ['D', 'Excluído'],
  renamed: ['R', 'Renomeado'],
  untracked: ['N', 'Novo, ainda não rastreado']
}

type Props = {
  id: string
  changes?: Changes
  version: number
  status: SessionStatus
  title: string
  onRefresh: () => Promise<void>
  comments: LineComment[]
  onComments: (comments: LineComment[]) => void
  onSendComments: (comments: LineComment[]) => Promise<void>
  onClose: () => void
}

export function ChangesPanel({ id, changes, version, onClose, ...props }: Props) {
  const { status, title, onRefresh, comments, onComments, onSendComments } = props
  const [error, setError] = useState<string>()
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  // A chave leva o id: trocar de thread não herda o que estava aberto.
  const toggle = (path: string) => {
    const next = new Set(expanded)
    const key = `${id}:${path}`
    if (!next.delete(key)) next.add(key)
    setExpanded(next)
  }
  const ok = changes?.state === 'ok' ? changes : undefined

  return (
    <aside className="changes" aria-label="Mudanças na pasta">
      <div className="topbar changes-top">
        <h2>Mudanças na pasta</h2>
        {ok && <Totals additions={ok.additions} deletions={ok.deletions} />}
        <button className="icon" title="Fechar (Esc)" aria-label="Fechar" onClick={onClose}>
          <X />
        </button>
      </div>
      <div className="changes-body">
        {!changes && <p className="changes-empty">Lendo o Git…</p>}
        {changes?.state === 'not-repo' && (
          <p className="changes-empty">Esta pasta não é um repositório Git.</p>
        )}
        {changes?.state === 'error' && <p className="changes-empty error">{changes.message}</p>}
        {ok && (
          <>
            <p className="changes-note">
              Tudo o que mudou na pasta desde {ok.sinceHead ? 'o último commit' : 'o ponto de partida'},
              não só o que o agente fez.
            </p>
            {ok.files.length === 0 && <p className="changes-empty">Nenhuma mudança.</p>}
            <ul>
              {ok.files.map((file) => (
                <li key={`${id}:${file.path}`}>
                  <FileRow
                    file={file}
                    open={expanded.has(`${id}:${file.path}`)}
                    onToggle={() => toggle(file.path)}
                  />
                  {expanded.has(`${id}:${file.path}`) && (
                    <Diff
                      id={id}
                      path={file.path}
                      version={version}
                      comments={comments.filter(({ path }) => path === file.path)}
                      onAdd={(comment) => onComments([...comments, comment])}
                      onRemove={(comment) => onComments(comments.filter((other) => other !== comment))}
                    />
                  )}
                </li>
              ))}
            </ul>
            {ok.omitted > 0 && (
              <p className="changes-note">Mais {ok.omitted} arquivos não aparecem na lista.</p>
            )}
          </>
        )}
      </div>
      {comments.length > 0 && (
        <div className="publish">
          <button
            className="primary"
            disabled={status !== 'idle'}
            title={status === 'idle' ? undefined : 'Espere o agente terminar'}
            onClick={() => {
              setError(undefined)
              onSendComments(comments).catch((cause) => setError(errorMessage(cause)))
            }}
          >
            <MessageSquarePlus /> Enviar {comments.length}{' '}
            {comments.length === 1 ? 'comentário' : 'comentários'} ao agente
          </button>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
      {ok && (
        <Publish key={id} id={id} title={title} status={status} version={version} onRefresh={onRefresh} />
      )}
    </aside>
  )
}

function FileRow({ file, open, onToggle }: { file: FileChange; open: boolean; onToggle: () => void }) {
  const [letter, label] = STATUS[file.status]
  const path = file.oldPath ? `${file.oldPath} → ${file.path}` : file.path
  const slash = file.path.lastIndexOf('/', file.path.length - 2)
  return (
    <button className="file" aria-expanded={open} title={path} onClick={onToggle}>
      <ChevronRight className="chevron" />
      <span className={`file-status ${file.status}`} title={label} aria-label={label}>
        {letter}
      </span>
      <span className="file-name">
        <span>{file.path.slice(slash + 1)}</span>
        <small>{file.oldPath ? `de ${file.oldPath}` : file.path.slice(0, Math.max(0, slash))}</small>
      </span>
      {file.additions !== undefined ? (
        <Totals additions={file.additions} deletions={file.deletions ?? 0} />
      ) : (
        <span className="muted">{file.binary ? 'binário' : 'sem contagem'}</span>
      )}
    </button>
  )
}

type DiffProps = {
  id: string
  path: string
  version: number
  comments: LineComment[]
  onAdd: (comment: LineComment) => void
  onRemove: (comment: LineComment) => void
}

const isAt = (comment: LineComment, { type, old, new: current }: DiffLine): boolean =>
  comment.removed === (type === 'del') && comment.line === (type === 'del' ? old : current)

function Diff({ id, path, version, comments, onAdd, onRemove }: DiffProps) {
  /** Linha em que a pessoa está escrevendo. */
  const [writing, setWriting] = useState<DiffLine>()
  const [diff, setDiff] = useState<FileDiff>()

  useEffect(() => {
    let stale = false
    void window.ade
      .getFileDiff(id, path)
      .catch((error: unknown): FileDiff => ({ hunks: [], note: String(error) }))
      .then((loaded) => !stale && setDiff(loaded))
    return () => {
      stale = true
    }
  }, [id, path, version])

  if (!diff) return <p className="diff-note">Carregando…</p>
  return (
    <>
      {diff.hunks.length > 0 && (
        <div className="hunks" tabIndex={0} role="region" aria-label={`Diff de ${path}`}>
          <div>
            {diff.hunks.map((hunk, index) => (
              <Fragment key={index}>
                <div className="hunk-header">{hunk.header}</div>
                {hunk.lines.map((line, position) => (
                  <Fragment key={position}>
                  <div className={`diff-line ${line.type}`}>
                    {line.type !== 'meta' && (
                      <button
                        className="comment-add"
                        title="Comentar esta linha"
                        aria-label={`Comentar a linha ${line.new ?? line.old}`}
                        onClick={() => setWriting(line)}
                      >
                        <MessageSquarePlus />
                      </button>
                    )}
                    <span aria-hidden>{line.old}</span>
                    <span aria-hidden>{line.new}</span>
                    <code>
                      {{ add: '+', del: '-', context: ' ', meta: '\\' }[line.type]}
                      {line.text}
                    </code>
                  </div>
                  {comments
                    .filter((comment) => isAt(comment, line))
                    .map((comment, index) => (
                      <div key={index} className="line-comment">
                        <p>{comment.text}</p>
                        <button className="icon" title="Apagar comentário" onClick={() => onRemove(comment)}>
                          <Trash2 />
                        </button>
                      </div>
                    ))}
                  {writing === line && (
                    <CommentBox
                      onCancel={() => setWriting(undefined)}
                      onSave={(text) => {
                        const removed = line.type === 'del'
                        const number = (removed ? line.old : line.new) ?? 0
                        onAdd({ conversation: id, path, line: number, removed, code: line.text, text })
                        setWriting(undefined)
                      }}
                    />
                  )}
                  </Fragment>
                ))}
              </Fragment>
            ))}
          </div>
        </div>
      )}
      {diff.note && <p className="diff-note">{diff.note}</p>}
    </>
  )
}

function CommentBox({ onSave, onCancel }: { onSave: (text: string) => void; onCancel: () => void }) {
  const [text, setText] = useState('')
  return (
    <form
      className="line-comment"
      onSubmit={(event) => {
        event.preventDefault()
        if (text.trim()) onSave(text.trim())
      }}
    >
      <textarea
        autoFocus
        rows={2}
        value={text}
        aria-label="Comentário"
        placeholder="O que mudar aqui?"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            onCancel()
          } else if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            event.currentTarget.form?.requestSubmit()
          }
        }}
      />
      <button type="button" onClick={onCancel}>
        Cancelar
      </button>
      <button className="primary" disabled={!text.trim()}>
        Comentar
      </button>
    </form>
  )
}
