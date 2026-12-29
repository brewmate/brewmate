import { useLayoutEffect, useRef, type RefObject } from 'react'

const MOVE_MS = 320

/**
 * Um cartão que muda de lugar desliza de onde estava. A mesma chave em `data-card` vale de uma
 * coluna para outra, mesmo que o elemento seja outro.
 */
export function useCardMotion(board: RefObject<HTMLElement | null>, paused: boolean): void {
  const before = useRef(new Map<string, { x: number; y: number }>())
  useLayoutEffect(() => {
    const root = board.current
    if (!root) return
    const origin = root.getBoundingClientRect()
    const still = paused || matchMedia('(prefers-reduced-motion: reduce)').matches
    const places = new Map<string, { x: number; y: number }>()
    for (const card of root.querySelectorAll<HTMLElement>('[data-card]')) {
      const { left, top } = card.getBoundingClientRect()
      // Rolar o quadro não é mover o cartão.
      const place = { x: left - origin.left + root.scrollLeft, y: top - origin.top + root.scrollTop }
      places.set(card.dataset.card!, place)
      const old = before.current.get(card.dataset.card!)
      if (still || !old || (Math.abs(old.x - place.x) < 1 && Math.abs(old.y - place.y) < 1)) continue
      card.animate([{ translate: `${old.x - place.x}px ${old.y - place.y}px` }, { translate: '0 0' }], {
        duration: MOVE_MS,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)'
      })
    }
    before.current = places
  })
}
