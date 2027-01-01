import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { RotateCw, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import type { TerminalEvent } from '../../../../shared/types'
import { TERMINAL_KEY, errorMessage, folderName } from '../../lib/format'
import { t } from '../../../../shared/i18n'
import { IconButton } from '../ui/Button'

const MIN_HEIGHT = 120

type Props = {
  id: string
  cwd: string
  branch?: string
  height: number
  onHeight: (height: number) => void
  onClose: () => void
}

/** O shell da conversa, na pasta em que o agente trabalha. */
export function TerminalPanel({ id, cwd, branch, height, onHeight, onClose }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const [exited, setExited] = useState<number>()
  const [error, setError] = useState<string>()
  /** Muda para abrir um shell novo. */
  const [run, setRun] = useState(0)

  useEffect(() => {
    const element = host.current!
    const style = getComputedStyle(element)
    const terminal = new Terminal({
      fontFamily: style.fontFamily,
      fontSize: 12.5,
      cursorBlink: true,
      macOptionIsMeta: false,
      scrollback: 5000,
      theme: colors(element)
    })
    const fit = new FitAddon()
    terminal.loadAddon(fit)
    terminal.open(element)
    fit.fit()
    setExited(undefined)
    setError(undefined)

    // O que chegar antes da foto fica na fila, para não se perder nem repetir.
    let next: number | undefined
    const early: TerminalEvent[] = []
    const receive = (event: TerminalEvent) => {
      if ('exited' in event) setExited(event.exited)
      else if (event.seq >= next!) {
        // Running code opens another shell in the place of the one that ended.
        setExited(undefined)
        terminal.write(event.data)
      }
    }
    const unsubscribe = window.ade.onTerminal((event) => {
      if (event.id !== id) return
      if (next === undefined) early.push(event)
      else receive(event)
    })
    let disposed = false
    window.ade.openTerminal(id, terminal.cols, terminal.rows).then(
      (snapshot) => {
        if (disposed) return
        terminal.write(snapshot.buffer)
        next = snapshot.next
        setExited(snapshot.exited)
        early.forEach(receive)
        terminal.focus()
      },
      (cause) => !disposed && setError(errorMessage(cause))
    )
    const typed = terminal.onData((data) => window.ade.writeTerminal(id, data))
    const resized = terminal.onResize(({ cols, rows }) => window.ade.resizeTerminal(id, cols, rows))
    const observer = new ResizeObserver(() => fit.fit())
    observer.observe(element)
    const scheme = matchMedia('(prefers-color-scheme: dark)')
    const recolor = () => (terminal.options.theme = colors(element))
    scheme.addEventListener('change', recolor)

    return () => {
      disposed = true
      unsubscribe()
      typed.dispose()
      resized.dispose()
      observer.disconnect()
      scheme.removeEventListener('change', recolor)
      terminal.dispose()
    }
  }, [id, run])

  const drag = (event: PointerEvent) => {
    const start = event.clientY
    const from = height
    const move = (moved: globalThis.PointerEvent) => {
      const max = window.innerHeight - 220
      onHeight(Math.max(MIN_HEIGHT, Math.min(max, from + start - moved.clientY)))
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
  }

  return (
    <section className="terminal-panel" aria-label="Terminal" style={{ height }}>
      <div className="terminal-resize" onPointerDown={drag} />
      <header>
        <strong>Terminal</strong>
        <span className="muted truncate" title={cwd}>
          {branch ?? folderName(cwd)}
        </span>
        {exited !== undefined && (
          <button className="terminal-restart" onClick={() => setRun(run + 1)}>
            <RotateCw /> {t('Ended ({code}). Open another', { code: exited })}
          </button>
        )}
        <IconButton
          className="push"
          label={t('End the shell')}
          onClick={() => void window.ade.closeTerminal(id).then(onClose)}
        >
          <Trash2 />
        </IconButton>
        <IconButton label={t('Hide the terminal ({keys})', { keys: TERMINAL_KEY })} onClick={onClose}>
          <X />
        </IconButton>
      </header>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div ref={host} className="terminal-host" />
    </section>
  )
}

/** As cores do tema atual; o xterm não entende `light-dark()`, então lê o valor já resolvido. */
function colors(element: HTMLElement) {
  const { color, backgroundColor } = getComputedStyle(element)
  return { foreground: color, background: backgroundColor, cursor: color, selectionBackground: '#7a7a8066' }
}
