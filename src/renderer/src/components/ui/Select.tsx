import { Check, ChevronDown } from 'lucide-react'
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { t } from '../../../../shared/i18n'
import { Tag } from './Tag'

export type SelectOption = {
  value: string
  label: string
  /** O texto do botão quando esta é a escolhida; sem ele, o `label`. */
  picked?: string
  description?: string
  tag?: string
  icon?: ReactNode
  /** Opções seguidas com o mesmo grupo ficam sob um título. */
  group?: string
}

type Props = {
  options: SelectOption[]
  value: string
  onChange: (value: string) => void
  disabled?: boolean
  /** O lado do botão com que a lista se alinha. */
  align?: 'left' | 'right'
  'aria-label'?: string
  'aria-labelledby'?: string
  'aria-describedby'?: string
}

/** Uma pausa maior que esta começa outra busca por digitação. */
const TYPING_MS = 700

const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/**
 * O select do app, no lugar do `<select>` do sistema. O foco fica sempre no botão; a lista vai para a
 * camada do topo, então nem uma janela nem uma área que rola a corta.
 */
export function Select({ options, value, onChange, disabled, align = 'left', ...aria }: Props) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const typed = useRef({ text: '', at: 0 })
  const chosen = options.findIndex((option) => option.value === value)
  // A lista pode encolher enquanto está aberta.
  const current = Math.min(active, options.length - 1)

  useLayoutEffect(() => {
    if (open) list.current?.showPopover({ source: trigger.current! })
  }, [open])

  const reveal = (index: number, block: 'center' | 'nearest') => {
    const box = list.current
    const item = box?.querySelectorAll<HTMLElement>('[role="option"]')[index]
    if (!box || !item) return
    const top = item.offsetTop
    const bottom = top + item.offsetHeight
    if (block === 'center') box.scrollTop = (top + bottom - box.clientHeight) / 2
    // No primeiro item, o título do grupo aparece junto.
    else if (index === 0) box.scrollTop = 0
    else if (top < box.scrollTop) box.scrollTop = top - 4
    else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom + 4 - box.clientHeight
  }
  useLayoutEffect(() => {
    // Só ao abrir: depois disso quem manda na rolagem é a pessoa.
    if (open) reveal(current, 'center')
  }, [open])

  const show = () => {
    typed.current.text = ''
    setActive(Math.max(chosen, 0))
    setOpen(true)
  }
  const go = (index: number) => {
    const next = Math.max(0, Math.min(index, options.length - 1))
    setActive(next)
    reveal(next, 'nearest')
  }
  const pick = (index: number) => {
    setOpen(false)
    const option = options[index]
    if (option && option.value !== value) onChange(option.value)
  }

  /** Vai à opção que começa com o que foi digitado; repetir uma letra passa pelas que começam com ela. */
  const search = (key: string, now: number) => {
    const from = open ? current : Math.max(chosen, 0)
    const text = now - typed.current.at > TYPING_MS ? key : typed.current.text + key
    const repeated = [...text].every((letter) => letter === text[0])
    const term = plain(repeated ? text[0]! : text)
    const start = repeated ? from + 1 : from
    if (!open) show()
    typed.current = { text, at: now }
    for (let step = 0; step < options.length; step++) {
      const index = (start + step) % options.length
      if (plain(options[index]!.label).startsWith(term)) return go(index)
    }
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const { key } = event
    const typing = typed.current.text !== '' && event.timeStamp - typed.current.at <= TYPING_MS
    if (key.length === 1 && (key !== ' ' || typing) && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault()
      return search(key, event.timeStamp)
    }
    if (!open) {
      if (!['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key) || event.metaKey || event.ctrlKey) return
      event.preventDefault()
      return show()
    }
    // Tab escolhe e segue para o próximo campo, como no select do sistema.
    if (key === 'Tab') return pick(current)
    const actions: Record<string, () => void> = {
      ArrowDown: () => go(current + 1),
      ArrowUp: () => go(current - 1),
      PageDown: () => go(current + 8),
      PageUp: () => go(current - 8),
      Home: () => go(0),
      End: () => go(options.length - 1),
      Enter: () => pick(current),
      ' ': () => pick(current),
      Escape: () => setOpen(false)
    }
    const action = actions[key]
    if (!action) return
    // O Escape daqui fecha só a lista, não a janela em volta.
    event.preventDefault()
    event.stopPropagation()
    action()
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        role="combobox"
        className="select"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-activedescendant={open && current >= 0 ? `${id}-${current}` : undefined}
        {...aria}
        onClick={() => (open ? setOpen(false) : show())}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      >
        <span className={chosen < 0 ? 'truncate muted' : 'truncate'}>{options[chosen]?.picked ?? options[chosen]?.label ?? t('Choose')}</span>
        <ChevronDown />
      </button>
      {open && (
        <div
          ref={list}
          id={`${id}-list`}
          popover="manual"
          role="listbox"
          className={`select-list ${align}`}
          aria-label={aria['aria-label']}
          aria-labelledby={aria['aria-labelledby']}
          // O foco não sai do botão.
          onMouseDown={(event) => event.preventDefault()}
        >
          {options.map(({ value: option, label, description, tag, icon, group }, index) => (
            <div key={option} role="presentation">
              {group && group !== options[index - 1]?.group && (
                <div className="select-group" role="presentation">
                  {group}
                </div>
              )}
              <div
                id={`${id}-${index}`}
                role="option"
                className="select-option"
                aria-selected={index === chosen}
                data-active={index === current || undefined}
                onPointerMove={() => index !== current && setActive(index)}
                onClick={() => pick(index)}
              >
                {icon && <span className="select-icon">{icon}</span>}
                <span className="select-text">
                  <span className="truncate">{label}</span>
                  {description && <small>{description}</small>}
                </span>
                {tag && <Tag>{tag}</Tag>}
                {index === chosen && <Check />}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
