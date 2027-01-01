import { accessSync, chmodSync, constants } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join } from 'node:path'
import * as pty from 'node-pty'
import { t } from '../../shared/i18n'
import type { TerminalEvent, TerminalSnapshot } from '../../shared/types'
import { agentEnv, unpacked } from '../process/env'

const MAX_BUFFER = 200_000
/** Intervalo mínimo entre envios à tela: um comando que imprime muito chega em milhares de pedaços. */
const FLUSH_MS = 8
/** How long a shell may take to read its startup files. */
const READY_MS = 15_000
/** A shell that does not announce its prompt has one when it has been quiet for this long. */
const QUIET_MS = 500
/** These announce it, unless the person turned that off; until then, they may still be reading their startup files. */
const ANNOUNCES = /^(?:zsh|fish)$/
const ANNOUNCES_QUIET_MS = 3000

/** Control characters, and the invisible ones that make a command look like another. */
const HIDDEN = /[^\P{Cc}\n\t]|\p{Cf}/u
/** Shells announce with this that a prompt is taking a paste, and that it stopped. */
const PASTE_MODE = /\x1b\[\?2004([hl])/g

type Terminal = {
  process?: pty.IPty
  buffer: string
  next: number
  exited?: number
  /** O que chegou desde o último envio. */
  pending: string
  timer?: NodeJS.Timeout
  shell: string
  /** Whether a prompt is taking a paste now; absent while the shell has said nothing about it. */
  prompt?: boolean
  /** The end of the last piece, in case an announcement was cut in two. */
  tail: string
  /** When it last printed something. */
  printed: number
  /** The person typed since the last time code ran here, so there may be a half-written command. */
  typed: boolean
  running?: boolean
}

/** Um shell por conversa. Continua rodando com o painel fechado. */
export class Terminals {
  private readonly terminals = new Map<string, Terminal>()

  constructor(private readonly emit: (event: TerminalEvent) => void) {}

  open(id: string, cwd: string, cols: number, rows: number): TerminalSnapshot {
    let terminal = this.terminals.get(id)
    // Um shell que terminou dá lugar a um novo quando o painel reabre.
    if (!terminal || terminal.exited !== undefined) {
      terminal = this.spawn(id, cwd, size(cols, 80), size(rows, 24))
    } else {
      this.resize(id, cols, rows)
    }
    // A foto já traz o que está pendente; enviado depois, apareceria duas vezes.
    this.flush(id, terminal)
    const { buffer, next, exited } = terminal
    return { buffer: buffer.slice(-MAX_BUFFER), next, exited }
  }

  write(id: string, data: string): void {
    const terminal = this.terminals.get(id)
    if (!terminal?.process) return
    terminal.typed = true
    terminal.process.write(data)
  }

  /** Runs code at the prompt, as if the person had pasted it. Opens the shell if needed. */
  async run(id: string, cwd: string, code: string): Promise<void> {
    const text = code.replace(/\r\n?/g, '\n').replace(/\n+$/, '')
    if (!text.trim()) return
    if (HIDDEN.test(text)) throw new Error(t('This code has invisible characters, which can hide another command. Copy it and check it before running.'))
    let terminal = this.terminals.get(id)
    const fresh = !terminal || terminal.exited !== undefined
    if (!terminal || fresh) terminal = this.spawn(id, cwd, 80, 24)
    // What is typed into a running program goes to that program.
    if (terminal.running || (!fresh && !atPrompt(terminal))) throw new Error(busy())
    terminal.running = true
    try {
      if (fresh) await this.prompt(id, terminal)
      if (terminal.typed) {
        // Cancels what was left at the prompt, which would join the code.
        if (terminal.prompt) terminal.prompt = false
        else terminal.printed = Date.now()
        terminal.process?.write('\x03')
        await this.prompt(id, terminal)
        terminal.typed = false
      }
      terminal.process?.write(
        // Sent as a paste, the lines run in order as a single entry. Without it, Ctrl+V keeps a tab from completing a name.
        terminal.prompt ? `\x1b[200~${text}\x1b[201~\r` : `${text.replaceAll('\t', '\x16\t').replaceAll('\n', '\r')}\r`
      )
      if (terminal.prompt) terminal.prompt = false
      terminal.printed = Date.now()
    } finally {
      terminal.running = false
    }
  }

  private async prompt(id: string, terminal: Terminal): Promise<void> {
    const limit = Date.now() + READY_MS
    while (!atPrompt(terminal)) {
      if (Date.now() > limit || this.terminals.get(id) !== terminal || !terminal.process) throw new Error(busy())
      await new Promise((resolve) => setTimeout(resolve, 30))
    }
  }

  resize(id: string, cols: number, rows: number): void {
    const running = this.terminals.get(id)?.process
    if (running) running.resize(size(cols, running.cols), size(rows, running.rows))
  }

  close(id: string): void {
    const terminal = this.terminals.get(id)
    this.terminals.delete(id)
    clearTimeout(terminal?.timer)
    if (!terminal?.process) return
    const { pid } = terminal.process
    try {
      // O shell lidera o próprio grupo: o sinal alcança o que ele iniciou.
      process.kill(-pid, 'SIGHUP')
    } catch {
      terminal.process.kill()
    }
  }

  closeAll(): void {
    for (const id of [...this.terminals.keys()]) this.close(id)
  }

  private spawn(id: string, cwd: string, cols: number, rows: number): Terminal {
    ensureHelper()
    const env = { ...agentEnv(), TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'Brewmate' }
    const shell = process.env.SHELL || '/bin/zsh'
    // Code that agents write has comments, which zsh only accepts at the prompt with this option.
    const args = basename(shell) === 'zsh' ? ['-l', '-o', 'interactivecomments'] : ['-l']
    const child = pty.spawn(shell, args, { name: 'xterm-256color', cwd, cols, rows, env })
    const terminal: Terminal = {
      process: child,
      buffer: '',
      // A panel still showing the shell that ended goes on with this one.
      next: this.terminals.get(id)?.next ?? 0,
      pending: '',
      shell: basename(shell),
      tail: '',
      printed: Date.now(),
      typed: false
    }
    this.terminals.set(id, terminal)
    child.onData((data) => {
      if (this.terminals.get(id) !== terminal) return
      terminal.buffer += data
      terminal.printed = Date.now()
      const announced = [...(terminal.tail + data).matchAll(PASTE_MODE)].at(-1)
      if (announced) terminal.prompt = announced[1] === 'h'
      terminal.tail = (terminal.tail + data).slice(-7)
      // Cortar a cada pedaço copiaria o histórico inteiro toda vez.
      if (terminal.buffer.length > MAX_BUFFER * 2) terminal.buffer = terminal.buffer.slice(-MAX_BUFFER)
      terminal.pending += data
      // O primeiro pedaço segue na hora, para o que a pessoa digita aparecer sem atraso.
      if (!terminal.timer) this.flush(id, terminal)
    })
    child.onExit(({ exitCode }) => {
      if (this.terminals.get(id) !== terminal) return
      this.flush(id, terminal)
      terminal.exited = exitCode
      terminal.process = undefined
      this.emit({ id, exited: exitCode })
    })
    return terminal
  }

  private flush(id: string, terminal: Terminal): void {
    clearTimeout(terminal.timer)
    terminal.timer = undefined
    if (!terminal.pending) return
    this.emit({ id, data: terminal.pending, seq: terminal.next++ })
    terminal.pending = ''
    terminal.timer = setTimeout(() => this.flush(id, terminal), FLUSH_MS)
  }
}

const busy = (): string => t('The terminal is busy. Wait for what is running there, or stop it, and try again.')

/** The shell is in front, with no program running, and waits for a command. */
function atPrompt({ process: child, shell, prompt, printed }: Terminal): boolean {
  // A login shell appears as `-zsh`.
  if (!child || basename(child.process).replace(/^-/, '') !== shell) return false
  return prompt ?? Date.now() - printed > (ANNOUNCES.test(shell) ? ANNOUNCES_QUIET_MS : QUIET_MS)
}

function size(value: number, fallback: number): number {
  return Number.isInteger(value) && value > 0 && value < 1000 ? value : fallback
}

let helperReady = false

/** O pacote do node-pty entrega o auxiliar do macOS sem permissão de execução. */
function ensureHelper(): void {
  if (helperReady || process.platform !== 'darwin') return
  const root = dirname(createRequire(import.meta.url).resolve('node-pty/package.json'))
  const helper = unpacked(join(root, 'prebuilds', `darwin-${process.arch}`, 'spawn-helper'))
  try {
    // Aberto direto do DMG, o app não pode gravar; se já dá para executar, não há o que mudar.
    accessSync(helper, constants.X_OK)
  } catch {
    chmodSync(helper, 0o755)
  }
  helperReady = true
}
