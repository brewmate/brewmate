import { ChevronDown, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Document } from '../../../../shared/documents'
import { t } from '../../../../shared/i18n'
import type { PromptAnswer } from '../../../../shared/types'
import { errorMessage } from '../../lib/format'
import { Prose } from '../chat/Prose'
import { Button, IconButton } from '../ui/Button'
import { CopyButton } from '../ui/CopyButton'
import { CodeView } from './CodeView'
import { FilePicker } from './FilePicker'

type Props = {
  /** A thread de onde vêm os documentos. */
  id: string
  documents: Document[]
  shown?: Document
  /** The line of the file to show, and a number that changes each time it is asked for. */
  line?: number
  asked?: number
  /** Muda quando o agente pode ter mexido na pasta. */
  version: number
  onChoose: (document: Document) => void
  /** Presente quando o plano mostrado espera uma resposta. */
  onAnswer?: (answer: PromptAnswer) => void
  onClose: () => void
}

const titleOf = (document: Document): string => document.title || t('Plan')

/** Os planos da thread e os arquivos da pasta dela, ao lado da conversa. */
export function DocumentsPanel({ id, documents, shown, line, asked, version, onChoose, onAnswer, onClose }: Props) {
  /** The person asked to choose another file. */
  const [choosing, setChoosing] = useState(false)
  // Something else to show, such as a plan that arrives, closes the choice.
  useEffect(() => setChoosing(false), [id, shown?.id, asked])
  const picking = choosing || !shown
  const path = shown && shown.kind !== 'plan' ? shown.path : undefined
  return (
    <aside className="changes documents" aria-label={t('Files')}>
      <div className="topbar changes-top">
        {shown ? (
          <Button className="file-title" title={path ?? titleOf(shown)} aria-expanded={picking} aria-label={t('Choose a file')} onClick={() => setChoosing(!choosing)}>
            <span className="truncate">{titleOf(shown)}</span>
            {path?.includes('/') && <small className="truncate">{path.slice(0, path.lastIndexOf('/'))}</small>}
            <ChevronDown />
          </Button>
        ) : (
          <h2 className="truncate">{t('Files')}</h2>
        )}
        <span className="file-tools">
          {!picking && path && <CopyButton text={path} label={t('Copy the path')} />}
          <IconButton title={t('Close (Esc)')} label={t('Close')} onClick={onClose}>
            <X />
          </IconButton>
        </span>
      </div>
      {picking ? (
        <FilePicker
          key={id}
          id={id}
          documents={documents}
          shown={shown}
          onChoose={(document) => {
            setChoosing(false)
            onChoose(document)
          }}
          onClose={() => (shown ? setChoosing(false) : onClose())}
        />
      ) : shown.kind === 'plan' ? (
        // A chave volta a rolagem ao começo ao trocar de documento.
        <div key={`${id}:${shown.id}`} className="documents-body" tabIndex={0} role="region" aria-label={titleOf(shown)}>
          <Prose text={shown.text} />
        </div>
      ) : (
        <FileView key={`${id}:${shown.id}`} id={id} file={shown} line={line} asked={asked} version={version} />
      )}
      {onAnswer && (
        <div className="documents-actions">
          <Button onClick={() => onAnswer({ type: 'deny' })}>{t('Deny')}</Button>
          <Button variant="primary" onClick={() => onAnswer({ type: 'allow' })}>
            {t('Follow the plan')}
          </Button>
        </div>
      )}
    </aside>
  )
}

type FileProps = Pick<Props, 'id' | 'line' | 'asked' | 'version'> & { file: Exclude<Document, { kind: 'plan' }> }

function FileView({ id, file: { kind, path, title }, line, asked, version }: FileProps) {
  const [file, setFile] = useState<{ text: string } | { error: string }>()
  const [asCode, setAsCode] = useState(kind === 'code' || line !== undefined)
  useEffect(() => {
    if (line !== undefined) setAsCode(true)
  }, [line, asked])
  // Until the new text arrives, the old one stays, and so does the scroll.
  useEffect(() => {
    let stale = false
    window.ade
      .readDocument(id, path)
      .then((text) => ({ text }), (cause: unknown) => ({ error: errorMessage(cause) }))
      .then((next) => !stale && setFile(next))
    return () => {
      stale = true
    }
  }, [id, path, version])
  return (
    <>
      {kind === 'markdown' && (
        <div className="file-views">
          <span className="choice" role="group" aria-label={t('How to show the file')}>
            <Button aria-pressed={!asCode} onClick={() => setAsCode(false)}>
              {t('Preview')}
            </Button>
            <Button aria-pressed={asCode} onClick={() => setAsCode(true)}>
              {t('Code')}
            </Button>
          </span>
        </div>
      )}
      <div key={String(asCode)} className={`documents-body ${asCode ? 'code' : ''}`} tabIndex={0} role="region" aria-label={title}>
        {!file ? (
          <p className="changes-empty">{t('Loading…')}</p>
        ) : 'error' in file ? (
          <p className="changes-empty">{file.error}</p>
        ) : asCode ? (
          <CodeView path={path} text={file.text} line={line} asked={asked} />
        ) : (
          // O cabeçalho YAML é para programas, não para leitura.
          <Prose text={file.text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')} />
        )}
      </div>
    </>
  )
}
