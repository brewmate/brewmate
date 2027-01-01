import type { ComponentProps } from 'react'
import { classes } from './classes'

type ButtonProps = ComponentProps<'button'> & { variant?: 'default' | 'primary' | 'danger' | 'ghost' }

/** Like the native one, it submits the form it is in unless it has `type="button"`. */
export function Button({ variant = 'default', className, ...props }: ButtonProps) {
  return <button className={classes(variant !== 'default' && variant, className)} {...props} />
}

type IconButtonProps = ComponentProps<'button'> & {
  /** What it does: read aloud, and shown on hover unless `title` says more. */
  label: string
}

export function IconButton({ label, title = label, className, ...props }: IconButtonProps) {
  return <button className={classes('icon', className)} title={title} aria-label={label} {...props} />
}
