import { useEffect, useRef, useState } from 'react'
import type { Summary } from '../../../shared/types'
import { folderName } from '../lib/format'
import { best } from '../lib/suggest'
import { t } from '../../../shared/i18n'

export type Command = { label: string; shortcut?: string; run: () => void }

type Props = {
  commands: Command[]
  /** Bots e projetos com quem falar. */
  targets: Command[]
  conversations: Summary[]
  placeholder?: string
  onOpen: (id: string) => void
  onClose: () => void
}

/** ⌘K: ações do app e qualquer thread, sem tirar as mãos do teclado. */
export function Palette({ commands, targets, conversations, placeholder = t('Search threads, bots, projects and actions'), onOpen, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const list = useRef<HTMLUListElement>(null)

  useEffect(() => dialog.current?.showModal(), [])

  const actions = [
    ...best(commands, query, ({ label }) => label),
    ...best(targets, query, ({ label }) => label)
  ].map(({ label, shortcut, run }, index) => ({
    key: `${index} ${label}`,
    label,
    detail: shortcut,
    run
  }))
  const found = best(
    [...conversations].sort((a, b) => Number(a.archived) - Number(b.archived) || b.updatedAt - a.updatedAt),
    query,
    ({ title, cwd }) => `${folderName(cwd)}/${title}`
  ).map(({ id, title, cwd, archived }) => ({
    key: id,
    label: title,
    detail: archived ? t('{folder} · finished', { folder: folderName(cwd) }) : folderName(cwd),
    run: () => onOpen(id)
  }))
  const entries = [...actions, ...found]
  const chosen = Math.min(active, entries.length - 1)

  useEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [chosen])

  const pick = (index: number) => {
    const entry = entries[index]
    if (!entry) return
    onClose()
    entry.run()
  }

  return (
    <dialog
      ref={dialog}
      className="palette"
      aria-label={t('Search commands and threads')}
      onClose={onClose}
      onPointerDown={(event) => event.target === event.currentTarget && onClose()}
      onKeyDown={(event) => {
        // O Escape daqui fecha só a paleta, não o painel por trás.
        if (event.key === 'Escape') {
          event.stopPropagation()
          event.preventDefault()
          return onClose()
        }
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
        if (step && entries.length > 0) {
          event.preventDefault()
          setActive((chosen + step + entries.length) % entries.length)
        } else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
          event.preventDefault()
          pick(chosen)
        }
      }}
    >
      <input
        autoFocus
        value={query}
        role="combobox"
        aria-expanded
        aria-controls="palette-list"
        aria-activedescendant={entries.length > 0 ? `palette-${chosen}` : undefined}
        aria-label={t('Search')}
        placeholder={placeholder}
        onChange={(event) => {
          setQuery(event.target.value)
          setActive(0)
        }}
      />
      <ul ref={list} id="palette-list" role="listbox">
        {entries.map(({ key, label, detail }, index) => (
          <li
            key={key}
            id={`palette-${index}`}
            role="option"
            aria-selected={index === chosen}
            onPointerMove={() => setActive(index)}
            onClick={() => pick(index)}
          >
            <span className="truncate">{label}</span>
            {detail && <small>{detail}</small>}
          </li>
        ))}
      </ul>
      {entries.length === 0 && <p>{t('Nothing found.')}</p>}
    </dialog>
  )
}
