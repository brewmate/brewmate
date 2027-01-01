import { ChevronRight, MessageSquarePlus, Trash2, X } from 'lucide-react'
import { Fragment, useEffect, useState } from 'react'
import type { Changes, DiffLine, FileChange, FileDiff, FileStatus } from '../../../../shared/changes'
import type { SessionStatus } from '../../../../shared/types'
import type { LineComment } from '../../lib/comments'
import { errorMessage } from '../../lib/format'
import { Publish } from './Publish'
import { t, type Label } from '../../../../shared/i18n'
import { Button, IconButton } from '../ui/Button'

export function Totals({ additions, deletions }: { additions: number; deletions: number }) {
  return (
    <span className="totals">
      <span className="added">+{additions}</span>
      <span className="removed">−{deletions}</span>
    </span>
  )
}

const STATUS: Record<FileStatus, [string, Label]> = {
  added: ['A', 'Added'],
  modified: ['M', 'Modified'],
  deleted: ['D', 'Deleted'],
  renamed: ['R', 'Renamed'],
  untracked: ['N', 'New, not tracked yet']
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
    <aside className="changes" aria-label={t('Changes in the folder')}>
      <div className="topbar changes-top">
        <h2>{t('Changes in the folder')}</h2>
        {ok && <Totals additions={ok.additions} deletions={ok.deletions} />}
        <IconButton title={t('Close (Esc)')} label={t('Close')} onClick={onClose}>
          <X />
        </IconButton>
      </div>
      <div className="changes-body">
        {!changes && <p className="changes-empty">{t('Reading Git…')}</p>}
        {changes?.state === 'not-repo' && (
          <p className="changes-empty">{t('This folder is not a Git repository.')}</p>
        )}
        {changes?.state === 'error' && <p className="changes-empty error">{changes.message}</p>}
        {ok && (
          <>
            <p className="changes-note">
              {t('Everything that changed in the folder since {since}, not only what the agent did.', {
                since: ok.sinceHead ? t('the last commit') : t('the starting point')
              })}
            </p>
            {ok.files.length === 0 && <p className="changes-empty">{t('No changes.')}</p>}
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
              <p className="changes-note">{t('{count} more files are not in the list.', { count: ok.omitted })}</p>
            )}
          </>
        )}
      </div>
      {comments.length > 0 && (
        <div className="publish">
          <Button
            variant="primary"
            disabled={status !== 'idle'}
            title={status === 'idle' ? undefined : t('Wait for the agent to finish')}
            onClick={() => {
              setError(undefined)
              onSendComments(comments).catch((cause) => setError(errorMessage(cause)))
            }}
          >
            <MessageSquarePlus /> {' '}
            {comments.length === 1
              ? t('Send 1 comment to the agent')
              : t('Send {count} comments to the agent', { count: comments.length })}
          </Button>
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
      <span className={`file-status ${file.status}`} title={t(label)} aria-label={t(label)}>
        {letter}
      </span>
      <span className="file-name">
        <span>{file.path.slice(slash + 1)}</span>
        <small>{file.oldPath ? t('from {path}', { path: file.oldPath }) : file.path.slice(0, Math.max(0, slash))}</small>
      </span>
      {file.additions !== undefined ? (
        <Totals additions={file.additions} deletions={file.deletions ?? 0} />
      ) : (
        <span className="muted">{file.binary ? t('binary') : t('no count')}</span>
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

  if (!diff) return <p className="diff-note">{t('Loading…')}</p>
  return (
    <>
      {diff.hunks.length > 0 && (
        <div className="hunks" tabIndex={0} role="region" aria-label={t('Diff of {path}', { path })}>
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
                        title={t('Comment on this line')}
                        aria-label={t('Comment on line {line}', { line: line.new ?? line.old ?? 0 })}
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
                        <IconButton label={t('Delete comment')} onClick={() => onRemove(comment)}>
                          <Trash2 />
                        </IconButton>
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
        aria-label={t('Comment|noun')}
        placeholder={t('What should change here?')}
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
      <Button type="button" onClick={onCancel}>
        {t('Cancel')}
      </Button>
      <Button variant="primary" disabled={!text.trim()}>
        {t('Comment')}
      </Button>
    </form>
  )
}
