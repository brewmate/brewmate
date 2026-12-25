import type { CSSProperties } from 'react'

/** Ordem em que os 16 pontos acendem ("twinkle", de transitions.dev). */
const ORDER = [7, 2, 11, 5, 14, 9, 0, 12, 3, 15, 6, 10, 13, 1, 8, 4]
const CYCLE_MS = 1200

/** Indicador de trabalho em matriz de pontos. */
export function Matrix() {
  return (
    <span className="matrix" aria-hidden>
      {ORDER.map((order, index) => (
        <i key={index} style={{ '--d': `${(order * CYCLE_MS) / 16 - CYCLE_MS}ms` } as CSSProperties} />
      ))}
    </span>
  )
}
