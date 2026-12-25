import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import type { RequestId } from './protocol'
import { t } from '@brewmate/shared/i18n'

const KILL_AFTER_MS = 2000
const STDERR_CHARS = 2000

type Handlers = {
  notification: (method: string, params: unknown) => void
  /** Todo pedido do servidor precisa de `respond` ou `reject`. */
  request: (id: RequestId, method: string, params: unknown) => void
  /** O processo acabou sem que `close` tenha sido chamado. */
  exit: (reason: string) => void
}

type Waiting = {
  resolve: (result: unknown) => void
  reject: (error: Error) => void
  timer?: NodeJS.Timeout
}

/** Como abrir um agente que fala JSON-RPC em linhas. */
export type Cli = {
  /** Aparece nos erros. */
  name: string
  args: string[]
  /** Campos que toda mensagem leva além dos do pedido. */
  envelope?: object
}

const CODEX: Cli = { name: 'Codex', args: ['app-server'] }

/** Um erro que o agente devolveu, com o código e os detalhes dele. */
export class RpcError extends Error {
  constructor(
    message: string,
    readonly code?: number,
    readonly data?: unknown
  ) {
    super(message)
  }
}

/** Um processo de agente: JSON-RPC em linhas pela entrada e saída padrão. */
export class AppServer {
  private readonly child: ChildProcessWithoutNullStreams
  private readonly waiting = new Map<RequestId, Waiting>()
  private nextId = 0
  private buffer = ''
  private closed = false
  /** O processo acabou sozinho. */
  exited = false
  stderr = ''

  constructor(
    command: string,
    cwd: string,
    env: Record<string, string>,
    private readonly handlers: Handlers,
    private readonly cli: Cli = CODEX
  ) {
    this.child = spawn(command, cli.args, { cwd, env, stdio: 'pipe' })
    this.child.stdout.setEncoding('utf8').on('data', (chunk: string) => this.read(chunk))
    this.child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      // Sem as cores de terminal.
      this.stderr = (this.stderr + chunk.replace(/\x1b\[[0-9;]*m/g, '')).slice(-STDERR_CHARS)
    })
    // Escrever num processo que acabou de sair não pode derrubar o app.
    this.child.stdin.on('error', () => {})
    this.child.on('error', (error) => this.fail(error.message))
    const ended = (code: number | null, signal: string | null): void =>
      this.fail(t('The {name} process ended ({reason}).', { name: cli.name, reason: signal ?? t('code {code}', { code: code ?? '?' }) }))
    this.child.on('close', ended)
    // Um neto pode segurar a saída aberta e adiar o `close`.
    this.child.on('exit', (code, signal) => setTimeout(ended, 200, code, signal).unref())
  }

  request<T>(method: string, params: unknown, timeoutMs?: number): Promise<T> {
    if (this.closed) return Promise.reject(new Error(t('The {name} process ended.', { name: this.cli.name })))
    const id = ++this.nextId
    return new Promise<T>((resolve, reject) => {
      const waiting: Waiting = { resolve: resolve as (result: unknown) => void, reject }
      if (timeoutMs) {
        waiting.timer = setTimeout(() => {
          this.waiting.delete(id)
          reject(new Error(t('{name} did not respond to `{method}`.', { name: this.cli.name, method })))
        }, timeoutMs)
      }
      this.waiting.set(id, waiting)
      this.write({ id, method, params })
    })
  }

  notify(method: string, params?: unknown): void {
    this.write({ method, params })
  }

  respond(id: RequestId, result: unknown): void {
    this.write({ id, result })
  }

  reject(id: RequestId, message: string, code = -32601): void {
    this.write({ id, error: { code, message } })
  }

  /** Encerra o processo e os comandos que ele tenha iniciado. */
  close(): void {
    if (this.closed) return
    this.closed = true
    this.rejectWaiting(t('The {name} process was stopped.', { name: this.cli.name }))
    const { pid, exitCode, signalCode } = this.child
    if (pid === undefined || exitCode !== null || signalCode !== null) return
    const tree = [pid, ...descendants(pid)]
    this.child.stdin.end()
    signal(tree, 'SIGTERM')
    const timer = setTimeout(signal, KILL_AFTER_MS, tree, 'SIGKILL')
    timer.unref()
  }

  private write(message: object): void {
    if (this.child.stdin.writable) this.child.stdin.write(`${JSON.stringify({ ...this.cli.envelope, ...message })}\n`)
  }

  private read(chunk: string): void {
    const lines = (this.buffer + chunk).split('\n')
    this.buffer = lines.pop() ?? ''
    for (const line of lines) {
      if (this.closed) return
      if (line.trim()) this.dispatch(line)
    }
  }

  private dispatch(line: string): void {
    let message: {
      id?: RequestId
      method?: string
      params?: unknown
      result?: unknown
      error?: { message?: string; code?: number; data?: unknown }
    }
    try {
      message = JSON.parse(line)
      if (typeof message !== 'object' || message === null) throw new Error('not an object')
    } catch {
      console.warn(`${this.cli.name}: ignored line (${line.length} characters that are not JSON-RPC)`)
      return
    }
    const { id, method } = message
    try {
      if (typeof method === 'string') {
        if (id === undefined) this.handlers.notification(method, message.params)
        else this.handlers.request(id, method, message.params)
        return
      }
      if (id === undefined) return
      const waiting = this.waiting.get(id)
      if (!waiting) return
      this.waiting.delete(id)
      clearTimeout(waiting.timer)
      const { error } = message
      if (error) {
        waiting.reject(new RpcError(error.message ?? t('{name} error.', { name: this.cli.name }), error.code, error.data))
      }
      else waiting.resolve(message.result)
    } catch (error) {
      console.error(`${this.cli.name}: failed to handle ${method ?? 'response'}`, error)
      if (method && id !== undefined) this.reject(id, 'The client failed to handle it.', -32603)
    }
  }

  private fail(reason: string): void {
    if (this.closed) return
    this.closed = true
    this.exited = true
    this.rejectWaiting(reason)
    this.handlers.exit(reason)
  }

  private rejectWaiting(reason: string): void {
    for (const { reject, timer } of this.waiting.values()) {
      clearTimeout(timer)
      reject(new Error(reason))
    }
    this.waiting.clear()
  }
}

function descendants(root: number): number[] {
  if (process.platform === 'win32') return []
  try {
    const table = execFileSync('/bin/ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' })
    const pairs = table.trim().split('\n').map((line) => line.trim().split(/\s+/).map(Number))
    const found = [root]
    for (const parent of found) {
      for (const [pid, ppid] of pairs) if (ppid === parent && pid) found.push(pid)
    }
    return found.slice(1)
  } catch {
    return []
  }
}

function signal(pids: number[], name: NodeJS.Signals): void {
  for (const pid of pids) {
    try {
      process.kill(pid, name)
    } catch {
      // Já terminou.
    }
  }
}
