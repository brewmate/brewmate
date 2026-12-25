import { useEffect, useRef } from 'react'
import { porongal } from '../lib/porongal'

/** Lado de cada ponto da grade, em pixels de CSS. */
const CELL = 3
const DOT = 2

/** Matriz de Bayer 8×8: o limiar de cada ponto, que transforma tons de cinza em pontilhado. */
const BAYER = (() => {
  let matrix = [[0]]
  while (matrix.length < 8) {
    const rows = (add: [number, number]) =>
      matrix.map((row) => add.flatMap((offset) => row.map((value) => value * 4 + offset)))
    matrix = [...rows([0, 2]), ...rows([3, 1])]
  }
  return matrix.map((row) => row.map((value) => (value + 0.5) / 64))
})()

/** Um quero-quero ao longe, em pontos da grade, e onde ele voa. */
const BIRD = ['#.....#', '##...##', '.##.##.', '...#...']
const FLOCK = [[0.13, 0.2], [0.29, 0.11], [0.71, 0.14], [0.9, 0.24]] as const

function draw(canvas: HTMLCanvasElement): void {
  const { clientWidth: width, clientHeight: height } = canvas
  const context = canvas.getContext('2d')
  if (!context || !width || !height) return
  const scale = window.devicePixelRatio
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  context.scale(scale, scale)
  const dark = matchMedia('(prefers-color-scheme: dark)').matches
  context.fillStyle = getComputedStyle(canvas).color
  const tone = porongal(width, height, dark)
  for (let row = 0; row * CELL < height; row++) {
    for (let column = 0; column * CELL < width; column++) {
      const value = tone(column * CELL, row * CELL)
      if (value <= BAYER[row % 8]![column % 8]!) continue
      // No tema claro o sol é o próprio papel, cercado de pontos.
      if (!dark && value > 1) continue
      context.globalAlpha = Math.min(1, 0.3 + value * 0.8)
      const size = value > 1.15 ? CELL : DOT
      context.fillRect(column * CELL, row * CELL, size, size)
    }
  }
  context.globalAlpha = 0.8
  for (const [left, top] of FLOCK) {
    const x = Math.round((left * width) / CELL)
    const y = Math.round((top * height) / CELL)
    BIRD.forEach((line, row) =>
      [...line].forEach((cell, column) => {
        if (cell === '#') context.fillRect((x + column) * CELL, (y + row) * CELL, CELL, CELL)
      })
    )
  }
}

/** Fundo decorativo; numa thread (`quiet`) ou atrás de uma lista (`low`) ele abre espaço para o texto. */
export function Landscape({ place }: { place?: 'quiet' | 'low' }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    let frame = 0
    const redraw = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => draw(canvas))
    }
    // Já neste quadro: um depois, o desenho antigo apareceria esticado no tamanho novo.
    const observer = new ResizeObserver(() => draw(canvas))
    observer.observe(canvas)
    const theme = matchMedia('(prefers-color-scheme: dark)')
    theme.addEventListener('change', redraw)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      theme.removeEventListener('change', redraw)
    }
  }, [])
  return <canvas ref={ref} className={`landscape ${place ?? ''}`} aria-hidden />
}
