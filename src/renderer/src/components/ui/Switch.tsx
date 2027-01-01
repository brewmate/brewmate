import type { ComponentProps } from 'react'

type Props = Omit<ComponentProps<'input'>, 'type' | 'role' | 'checked' | 'onChange' | 'className'> & {
  checked: boolean
  onChange: (on: boolean) => void
}

/** On or off, right away. It needs a label: around it, or in `aria-label`. */
export function Switch({ onChange, ...props }: Props) {
  return <input type="checkbox" role="switch" className="switch" onChange={(event) => onChange(event.target.checked)} {...props} />
}
