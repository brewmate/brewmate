import type { CSSProperties } from 'react'

export type Mark = 'think' | 'search' | 'run' | 'edit' | 'done' | 'failed' | 'ask'

const CYCLE_MS = 1200

/**
 * Nove pontos por marca, linha a linha: em que passo do ciclo cada um acende. Parada, a marca
 * mostra só os pontos do passo 0, e é por eles que se reconhece cada uma.
 */
const MARKS: Record<Mark, { steps: number; order: (number | null)[] }> = {
  // Uma volta pela borda.
  think: { steps: 8, order: [0, 1, 2, 7, 0, 3, 6, 5, 4] },
  // Uma coluna que varre.
  search: { steps: 3, order: [1, 2, 0, 1, 2, 0, 1, 2, 0] },
  // O sinal do terminal, com o cursor embaixo.
  run: { steps: 2, order: [0, null, null, null, 0, null, 0, null, 1] },
  // Uma linha por vez, de cima para baixo.
  edit: { steps: 3, order: [0, 0, 0, 1, 1, 1, 2, 2, 2] },
  done: { steps: 1, order: [null, null, 0, 0, null, 0, null, 0, null] },
  failed: { steps: 1, order: [0, null, 0, null, 0, null, 0, null, 0] },
  ask: { steps: 1, order: [0, 0, null, null, 0, 0, null, 0, null] }
}

/** Uma marca de pontos por tipo de trabalho: anda enquanto ele acontece e para quando termina. */
export function Matrix({ mark = 'think', still = false }: { mark?: Mark; still?: boolean }) {
  const { steps, order } = MARKS[mark]
  const moving = !still && steps > 1
  return (
    <span className={`matrix ${moving ? 'moving' : ''}`} aria-hidden>
      {order.map((step, index) => (
        <i
          key={index}
          className={step === 0 ? 'lit' : step === null ? 'off' : ''}
          style={moving && step !== null ? ({ '--d': `${(step * CYCLE_MS) / steps - CYCLE_MS}ms` } as CSSProperties) : undefined}
        />
      ))}
    </span>
  )
}
