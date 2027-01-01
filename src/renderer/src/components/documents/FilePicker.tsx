import { ChevronRight, FileCode, FileText, Folder, FolderOpen, Search } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { fileDocument, type Document } from '../../../../shared/documents'
import { t } from '../../../../shared/i18n'
import type { FileList } from '../../../../shared/types'
import { rowsOf, treeOf, type Row } from '../../lib/files'
import { errorMessage } from '../../lib/format'
import { best } from '../../lib/suggest'

/** More rows than anyone reads, and few enough to draw at once. */
const MAX_ROWS = 1000
const MAX_FOUND = 200

type Entry = { key: string; document?: Document; row?: Row; name: string; detail?: string }

type Props = {
  id: string
  /** What this thread wrote or opened, from the oldest to the newest. */
  documents: Document[]
  shown?: Document
  onChoose: (document: Document) => void
  onClose: () => void
}

/** Chooses a file of the folder of the thread: a tree, or a list while there is something in the search. */
export function FilePicker({ id, documents, shown, onChoose, onClose }: Props) {
  const [list, setList] = useState<FileList | { error: string }>()
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const [active, setActive] = useState(0)
  const body = useRef<HTMLDivElement>(null)
  const listId = useId()

  // Read again every time it opens: the agent may have created a file.
  useEffect(() => {
    let stale = false
    window.ade
      .listFiles({ id })
      .catch((cause: unknown) => ({ error: errorMessage(cause) }))
      .then((next) => !stale && setList(next))
    return () => {
      stale = true
    }
  }, [id])

  const files = list && 'files' in list ? list.files : undefined
  const tree = useMemo(() => treeOf(files ?? []), [files])
  const term = query.trim()
  const { mine, project, cut } = useMemo(() => {
    const ofFile = (path: string): Entry => {
      const name = path.slice(path.lastIndexOf('/') + 1)
      return { key: `file ${path}`, document: fileDocument(path), name, detail: path.slice(0, -name.length - 1) }
    }
    const mine = [...documents]
      .reverse()
      // The files of the thread are in the project too, and the search finds them there.
      .filter((document) => !term || (document.kind === 'plan' && (document.title || t('Plan')).toLowerCase().includes(term.toLowerCase())))
      .map((document): Entry => ({
        key: `mine ${document.id}`,
        document,
        name: document.title || t('Plan'),
        detail: document.kind === 'plan' ? t('Plan') : document.path.slice(0, -document.title.length - 1)
      }))
    if (term) {
      const found = best(files ?? [], term, (path) => path, MAX_FOUND + 1)
      return { mine, project: found.slice(0, MAX_FOUND).map(ofFile), cut: found.length > MAX_FOUND }
    }
    const rows = rowsOf(tree, open)
    return {
      mine,
      project: rows.slice(0, MAX_ROWS).map((row): Entry => ({ key: `row ${row.path}`, row, name: row.name, document: row.folder ? undefined : fileDocument(row.path) })),
      cut: rows.length > MAX_ROWS
    }
  }, [documents, files, open, term, tree])
  const entries = [...mine, ...project]
  const current = Math.min(active, entries.length - 1)

  useEffect(() => {
    body.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest' })
  }, [current, term])

  const toggle = (path: string) => {
    const next = new Set(open)
    if (!next.delete(path)) next.add(path)
    setOpen(next)
  }
  const pick = (entry: Entry | undefined) => {
    if (entry?.document) onChoose(entry.document)
    else if (entry?.row) toggle(entry.row.path)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    const row = entries[current]?.row
    const actions: Record<string, (() => void) | undefined> = {
      ArrowDown: () => setActive(Math.min(current + 1, entries.length - 1)),
      ArrowUp: () => setActive(Math.max(current - 1, 0)),
      Enter: () => pick(entries[current]),
      Escape: onClose,
      // With text in the search, these move the cursor in it.
      ArrowRight: !query && row?.folder && !open.has(row.path) ? () => toggle(row.path) : undefined,
      ArrowLeft: !query && row ? () => collapse(row) : undefined
    }
    const action = actions[event.key]
    if (!action || event.nativeEvent.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    action()
  }
  /** Closes the folder, or goes up to the one that holds the file. */
  const collapse = (row: Row) => {
    if (row.folder && open.has(row.path)) return toggle(row.path)
    const parent = row.path.slice(0, Math.max(0, row.path.lastIndexOf('/')))
    const at = entries.findIndex((entry) => entry.row?.path === parent)
    if (at >= 0) setActive(at)
  }

  const item = (entry: Entry, index: number) => {
    const { row, document } = entry
    const expanded = row?.folder ? open.has(row.path) : undefined
    const Icon = row?.folder ? (expanded ? FolderOpen : Folder) : document?.kind === 'code' ? FileCode : FileText
    return (
      <div
        key={entry.key}
        id={`${listId}-${index}`}
        role="treeitem"
        className="file-entry"
        aria-level={(row?.depth ?? 0) + 1}
        aria-expanded={expanded}
        aria-selected={document !== undefined && document.id === shown?.id}
        data-active={index === current || undefined}
        style={row && { paddingLeft: 10 + row.depth * 14 }}
        onPointerMove={() => index !== current && setActive(index)}
        // The focus stays in the search, where the arrows work.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => pick(entry)}
      >
        {row && <ChevronRight className={row.folder ? 'chevron' : 'chevron none'} />}
        <Icon />
        <span className="truncate">{entry.name}</span>
        {entry.detail && <small className="truncate">{entry.detail}</small>}
      </div>
    )
  }

  return (
    <div className="file-picker" onKeyDown={onKeyDown}>
      <label className="search">
        <Search />
        <input
          autoFocus
          value={query}
          placeholder={t('Search files')}
          aria-label={t('Search files')}
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={current >= 0 ? `${listId}-${current}` : undefined}
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(0)
          }}
        />
      </label>
      <div ref={body} id={listId} className="file-entries" role="tree" aria-label={t('Files')}>
        {mine.length > 0 && (
          <div role="group" aria-label={t('In this thread')}>
            <h3 className="group">{t('In this thread')}</h3>
            {mine.map(item)}
          </div>
        )}
        <div role="group" aria-label={t('Project')}>
          <h3 className="group">{t('Project')}</h3>
          {project.map((entry, index) => item(entry, mine.length + index))}
        </div>
        {!list && <p className="changes-empty">{t('Loading…')}</p>}
        {list && 'error' in list && <p className="changes-empty error">{list.error}</p>}
        {files && entries.length === 0 && <p className="changes-empty">{t('Nothing found.')}</p>}
        {cut && <p className="changes-note">{t('There are more files. Search to find them.')}</p>}
        {list && 'files' in list && list.partial && <p className="changes-note">{t('This folder has too many files, and some are missing from the list.')}</p>}
      </div>
    </div>
  )
}
