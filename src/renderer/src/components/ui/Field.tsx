import type { ComponentProps, ReactNode } from 'react'

type FieldProps = {
  label: string
  /** Goes below the field. */
  hint?: ReactNode
  /** Marks the field as wrong; `hint` says why. */
  invalid?: boolean
}

function Field({ label, hint, children }: Omit<FieldProps, 'invalid'> & { children: ReactNode }) {
  return (
    <label className="field">
      {label}
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}

export function TextInput({ label, hint, invalid, ...props }: FieldProps & ComponentProps<'input'>) {
  return (
    <Field label={label} hint={hint}>
      <input aria-invalid={invalid} {...props} />
    </Field>
  )
}

export function TextArea({ label, hint, invalid, ...props }: FieldProps & ComponentProps<'textarea'>) {
  return (
    <Field label={label} hint={hint}>
      <textarea aria-invalid={invalid} {...props} />
    </Field>
  )
}
