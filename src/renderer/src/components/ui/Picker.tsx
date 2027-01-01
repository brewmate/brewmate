import { Check, ChevronDown } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Tag } from './Tag'

type Props = {
  /** Lido no botão e no menu. */
  name: string
  value: string
  title: string
  button: ReactNode
  align?: 'left' | 'right'
  onOpen?: () => void
  /** Muda quando as opções mudam, para o foco voltar à escolhida. */
  version?: unknown
  children: (close: () => void) => ReactNode
}

/** Botão que abre um menu para cima, com setas, Escape e clique fora. */
export function Picker({ name, value, title, button, align = 'right', onOpen, version, children }: Props) {
  const [maxHeight, setMaxHeight] = useState<number | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const open = maxHeight !== null

  const close = () => {
    setMaxHeight(null)
    trigger.current?.focus()
  }

  useEffect(() => {
    if (!open) return
    const items = root.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]')
    const checked =
      root.current?.querySelector<HTMLElement>('[data-autofocus]') ??
      root.current?.querySelector<HTMLElement>('[aria-checked="true"]')
    ;(checked ?? items?.[0])?.focus()
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setMaxHeight(null)
    }
    window.addEventListener('pointerdown', outside)
    return () => window.removeEventListener('pointerdown', outside)
  }, [open, version])

  return (
    <div
      className={`picker ${align}`}
      ref={root}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          setMaxHeight(null)
        }
      }}
      onKeyDown={(event) => {
        if (!open) return
        if (event.key === 'Escape') {
          event.stopPropagation()
          return close()
        }
        const step = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[event.key]
        if (step === undefined) return
        // No campo de busca, Home e End andam no texto.
        if (event.target instanceof HTMLInputElement && !Number.isFinite(step)) return
        event.preventDefault()
        const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)')]
        const at = Math.max(items.indexOf(document.activeElement as HTMLElement), step > 0 ? -1 : 0)
        const next = Number.isFinite(step) ? (at + step + items.length) % items.length : step < 0 ? 0 : -1
        items.at(next)?.focus()
      }}
    >
      <button
        ref={trigger}
        className="picker-button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${name}: ${value}`}
        title={title}
        onClick={(event) => {
          if (open) return close()
          // O menu abre para cima e não pode passar do topo da janela.
          setMaxHeight(event.currentTarget.getBoundingClientRect().top - 16)
          onOpen?.()
        }}
      >
        {button}
        <ChevronDown />
      </button>
      {open && (
        <div className="picker-menu" role="menu" aria-label={name} style={{ maxHeight }}>
          {children(close)}
        </div>
      )}
    </div>
  )
}

type OptionProps = { checked: boolean; disabled?: boolean; title: string; description?: string; tag?: string; icon?: ReactNode; onPick: () => void }

export function Option({ checked, disabled, title, description, tag, icon, onPick }: OptionProps) {
  return (
    <button role="menuitemradio" aria-checked={checked} disabled={disabled} tabIndex={-1} onClick={onPick}>
      {icon}
      <span className="option-text">
        {title}
        {description && <small>{description}</small>}
      </span>
      {tag && <Tag>{tag}</Tag>}
      {checked && <Check />}
    </button>
  )
}
