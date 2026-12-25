import { ChevronRight } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { IS_MAC } from '../../lib/format'

export type MenuItem =
  | { separator: true }
  | {
      id: string
      label: string
      /** A letra que, com ⇧⌘, faz o mesmo. */
      shortcut?: string
      disabled?: boolean
      danger?: boolean
    }
  | { label: string; items: MenuItem[] }

type Props = {
  label: string
  /** Onde a pessoa clicou, em coordenadas da janela. */
  at: { x: number; y: number }
  items: MenuItem[]
  onPick: (id: string) => void
  onClose: () => void
}

/** Distância mínima até a borda da janela. */
const EDGE = 8
/** Tempo para o ponteiro cortar caminho pelos vizinhos até o submenu, sem que ele feche. */
const CROSSING_MS = 150
const SUBMENU_MS = 100

/** O menu do botão direito. Fecha ao escolher, clicar fora, rolar a tela ou apertar Escape. */
export function Menu({ label, at, items, onPick, onClose }: Props) {
  const menu = useRef<HTMLDivElement>(null)
  const before = useRef<Element | null>(null)
  const close = useRef(onClose)
  close.current = onClose

  useLayoutEffect(() => {
    const element = menu.current!
    before.current ??= document.activeElement
    element.showPopover()
    const { offsetWidth: width, offsetHeight: height } = element
    const left = at.x + width + EDGE > innerWidth ? at.x - width : at.x
    element.style.left = `${Math.max(EDGE, left)}px`
    element.style.top = `${Math.max(EDGE, Math.min(at.y, innerHeight - height - EDGE))}px`
    element.focus()
  }, [at])

  useEffect(() => {
    const outside = (event: Event) => {
      if (!menu.current?.contains(event.target as Node)) close.current()
    }
    const resized = () => close.current()
    window.addEventListener('pointerdown', outside)
    window.addEventListener('scroll', outside, true)
    window.addEventListener('resize', resized)
    return () => {
      window.removeEventListener('pointerdown', outside)
      window.removeEventListener('scroll', outside, true)
      window.removeEventListener('resize', resized)
    }
  }, [])

  /** Fecha e devolve o foco a quem o tinha. */
  const leave = () => {
    if (before.current instanceof HTMLElement && before.current.isConnected) before.current.focus()
    onClose()
  }
  return (
    <div
      // Sem caixa própria: abrir o menu não empurra nada em volta.
      style={{ display: 'contents' }}
      onContextMenu={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
      onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && onClose()}
    >
      <List
        ref={menu}
        label={label}
        items={items}
        onLeave={leave}
        onPick={(id) => {
          leave()
          onPick(id)
        }}
      />
    </div>
  )
}

type ListProps = {
  ref: RefObject<HTMLDivElement | null>
  label: string
  items: MenuItem[]
  onPick: (id: string) => void
  onLeave: () => void
  /** Só num submenu: volta ao item que o abriu. */
  onBack?: () => void
}

function List({ ref, label, items, onPick, onLeave, onBack }: ListProps) {
  const [open, setOpen] = useState<{ index: number; keyboard: boolean } | null>(null)
  const hovered = useRef<number | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const buttons = () => [...ref.current!.querySelectorAll<HTMLElement>(':scope > .menu-item:not(:disabled)')]

  const hover = (index: number, button: HTMLElement, submenu: boolean) => {
    if (hovered.current === index) return
    hovered.current = index
    clearTimeout(timer.current)
    const enter = () => {
      button.focus()
      if (submenu) {
        timer.current = setTimeout(
          () => setOpen((current) => (current?.index === index ? current : { index, keyboard: false })),
          SUBMENU_MS
        )
      }
    }
    if (open && open.index !== index) timer.current = setTimeout(enter, CROSSING_MS)
    else enter()
  }
  const unhover = () => {
    hovered.current = null
    clearTimeout(timer.current)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    // Com o menu aberto, os atalhos da tela não valem.
    event.stopPropagation()
    const { key } = event
    if (event.metaKey || event.ctrlKey) {
      const match = items.find((item) => 'id' in item && item.shortcut === key.toLowerCase() && !item.disabled)
      if (!event.shiftKey || !match || !('id' in match)) return
      event.preventDefault()
      return onPick(match.id)
    }
    const all = buttons()
    const at = all.indexOf(document.activeElement as HTMLElement)
    const actions: Record<string, () => void> = {
      ArrowDown: () => all[(at + 1) % all.length]?.focus(),
      ArrowUp: () => all.at(at <= 0 ? -1 : at - 1)?.focus(),
      Home: () => all[0]?.focus(),
      End: () => all.at(-1)?.focus(),
      ArrowRight: () => all[at]?.ariaHasPopup && all[at].click(),
      ArrowLeft: () => onBack?.(),
      Escape: onLeave,
      Tab: onLeave
    }
    const action = actions[key]
    if (action) {
      event.preventDefault()
      return action()
    }
    // Uma letra passa pelos itens que começam com ela.
    if (key.length !== 1 || key === ' ') return
    const after = [...all.slice(at + 1), ...all.slice(0, at + 1)]
    after.find(({ textContent }) => textContent?.toLowerCase().startsWith(key.toLowerCase()))?.focus()
  }

  return (
    <div
      ref={ref}
      popover="manual"
      role="menu"
      aria-label={label}
      tabIndex={-1}
      className={onBack ? 'menu submenu' : 'menu'}
      onKeyDown={onKeyDown}
      // Clicar numa divisória não tira o foco do menu.
      onMouseDown={(event) => event.preventDefault()}
      onPointerLeave={() => {
        unhover()
        if (!open) ref.current?.focus()
      }}
    >
      {items.map((item, index) => {
        if ('separator' in item) return <hr key={index} />
        // Ir para outro item fecha o submenu.
        const onFocus = () => setOpen((current) => (current?.index === index ? current : null))
        if ('items' in item) {
          const expanded = open?.index === index
          return [
            <button
              key={index}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="menu-item"
              aria-haspopup="menu"
              aria-expanded={expanded}
              onFocus={onFocus}
              onPointerMove={(event) => hover(index, event.currentTarget, true)}
              onClick={(event) => {
                clearTimeout(timer.current)
                // Um clique sem ponteiro veio do teclado.
                setOpen({ index, keyboard: event.detail === 0 })
              }}
            >
              {item.label}
              <ChevronRight />
            </button>,
            expanded && (
              <Submenu
                key={`${index}-submenu`}
                label={item.label}
                items={item.items}
                keyboard={open.keyboard}
                onEnter={unhover}
                onPick={onPick}
                onLeave={onLeave}
                onBack={() => setOpen(null)}
              />
            )
          ]
        }
        return (
          <button
            key={index}
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={item.danger ? 'menu-item danger' : 'menu-item'}
            disabled={item.disabled}
            onFocus={onFocus}
            onPointerMove={(event) => hover(index, event.currentTarget, false)}
            onClick={() => onPick(item.id)}
          >
            {item.label}
            {item.shortcut && <kbd>{(IS_MAC ? '⇧⌘' : 'Ctrl+Shift+') + item.shortcut.toUpperCase()}</kbd>}
          </button>
        )
      })}
    </div>
  )
}

type SubmenuProps = Omit<ListProps, 'ref'> & { keyboard: boolean; onEnter: () => void; onBack: () => void }

function Submenu({ keyboard, onEnter, onBack, ...list }: SubmenuProps) {
  const ref = useRef<HTMLDivElement>(null)
  const opener = () => ref.current!.parentElement!.previousElementSibling as HTMLElement
  useLayoutEffect(() => {
    // O item que abre serve de âncora para a posição.
    ref.current!.showPopover({ source: opener() })
    if (keyboard) ref.current!.querySelector<HTMLElement>('.menu-item:not(:disabled)')?.focus()
  }, [keyboard])
  return (
    <div role="presentation" onPointerEnter={onEnter}>
      <List
        {...list}
        ref={ref}
        onBack={() => {
          opener().focus()
          onBack()
        }}
      />
    </div>
  )
}
