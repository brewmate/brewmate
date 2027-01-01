import { useEffect, useRef, type ComponentProps, type ReactNode, type RefObject } from 'react'
import { classes } from './classes'

type DialogProps = Omit<ComponentProps<'dialog'>, 'ref'> & {
  ref?: RefObject<HTMLDialogElement | null>
  /** Left alone, the browser would focus the area that scrolls. */
  initialFocus: RefObject<HTMLElement | null>
}

/** A window over the app. It opens when mounted, and every way out, Escape included, goes through `onClose`. */
export function Dialog({ ref, initialFocus, className, onKeyDown, ...props }: DialogProps) {
  const own = useRef<HTMLDialogElement>(null)
  const dialog = ref ?? own
  useEffect(() => {
    dialog.current?.showModal()
    initialFocus.current?.focus()
  }, [])
  return (
    <dialog
      ref={dialog}
      className={classes('dialog', className)}
      onKeyDown={(event) => {
        // The shortcuts of the screen below do not apply here.
        event.stopPropagation()
        onKeyDown?.(event)
      }}
      {...props}
    />
  )
}

type FormDialogProps = Omit<DialogProps, 'title' | 'onSubmit'> & {
  title: string
  /** Called only when the fields are valid, by the main button, Enter or ⌘Enter. */
  onSubmit: () => void
  error?: string
  /** The buttons. Those after `push` go to the right. */
  footer: ReactNode
  /** Goes to the left of the fields, and makes the window wider. */
  aside?: ReactNode
}

export function FormDialog({ title, onSubmit, error, footer, aside, className, children, ...props }: FormDialogProps) {
  const form = useRef<HTMLFormElement>(null)
  const fields = (
    <div className="dialog-fields">
      <h2>{title}</h2>
      {children}
    </div>
  )
  return (
    <Dialog
      className={classes('dialog-form', aside !== undefined && 'wide', className)}
      aria-label={title}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return
        event.preventDefault()
        form.current?.requestSubmit()
      }}
      {...props}
    >
      <form
        ref={form}
        onSubmit={(event) => {
          event.preventDefault()
          onSubmit()
        }}
      >
        {aside === undefined ? (
          fields
        ) : (
          <div className="dialog-columns">
            {aside}
            {fields}
          </div>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <footer>{footer}</footer>
      </form>
    </Dialog>
  )
}
