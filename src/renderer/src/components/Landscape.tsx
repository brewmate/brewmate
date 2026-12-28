import { useEffect, useRef } from 'react'
import { BAYER } from '../lib/bayer'

/** Lado de cada ponto da grade, em pixels de CSS. */
const CELL = 2
const DOT = 1.25

/** Até onde os pontos sobem a partir do pé, em pixels, no ponto mais alto. */
const REACH = 150

/** Quanto de ponto há neste lugar: mais cheio no pé, sumindo para cima numa beirada ondulada. */
function tone(x: number, y: number, height: number): number {
  const crest = 0.75 + Math.sin(x / 140) * 0.15 + Math.sin(x / 47 + 2) * 0.1
  const far = (height - y) / (REACH * crest)
  if (far >= 1) return 0
  const grain = Math.sin(x / 23 + far * 9) * 0.1 + Math.sin(far * 26 - x / 61) * 0.1
  return ((1 - far) ** 1.6 + grain * (1 - far)) * 0.8
}

function draw(canvas: HTMLCanvasElement): void {
  const { clientWidth: width, clientHeight: height } = canvas
  const context = canvas.getContext('2d')
  if (!context || !width || !height) return
  const scale = window.devicePixelRatio
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  context.scale(scale, scale)
  context.fillStyle = getComputedStyle(canvas).color
  for (let row = 0; row * CELL < height; row++) {
    for (let column = 0; column * CELL < width; column++) {
      const value = tone(column * CELL, row * CELL, height)
      if (value <= BAYER[row % 8]![column % 8]!) continue
      context.globalAlpha = Math.min(1, 0.3 + value * 0.8)
      context.fillRect(column * CELL, row * CELL, DOT, DOT)
    }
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
