/** Fila que alimenta o SDK enquanto a thread estiver aberta. */
export class MessageQueue<T> implements AsyncIterable<T> {
  private readonly pending: T[] = []
  private wake: (() => void) | null = null
  private ended = false

  push(message: T): void {
    this.pending.push(message)
    this.wake?.()
  }

  end(): void {
    this.ended = true
    this.wake?.()
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<T> {
    for (;;) {
      const next = this.pending.shift()
      if (next !== undefined) {
        yield next
      } else if (this.ended) {
        return
      } else {
        await new Promise<void>((resolve) => (this.wake = resolve))
        this.wake = null
      }
    }
  }
}
