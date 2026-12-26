import { BAYER } from './bayer'

/** Uma silhueta num quadro de 100 × 100: o corpo, o contorno que o engorda e as partes só de traço. */
export type Outline = { body: string; round: number; lines?: string; lineWidth: number }

/** Quanto o desenho pode passar do quadro. */
export const MARGIN = 4
const SIZE = 100 + 2 * MARGIN
/** Lado de cada ponto. */
const CELL = 1.5
/** Até onde a luz da borda entra, e quantos tons ela clareia. */
const RIM = 11
const RIM_TONES = 1.25
/** De que altura até qual a luz de baixo sobe, e quantos tons ela clareia. */
const [LIT, DARK] = [94, 30]
const GLOW_TONES = 1.9
/** Tons acima da cor de base. */
const TONES = 3

/**
 * A luz de um bot em pontos: para cada tom, do mais escuro ao mais claro, os quadradinhos que
 * chegam nele ou passam dele. Desenhados nessa ordem, cada tom cobre o anterior.
 */
export function shade({ body, round, lines, lineWidth }: Outline): string[] {
  const inside = silhouette({ body, round, lines, lineWidth })
  const border = borderOf(inside)
  const count = Math.ceil(SIZE / CELL)
  const tones = Array.from({ length: TONES }, () => '')
  for (let row = 0; row < count; row++) {
    const y = (row + 0.5) * CELL
    const glow = Math.max(0, Math.min(1, (y - MARGIN - DARK) / (LIT - DARK)))
    /** Onde começou a faixa aberta de cada tom: pontos vizinhos viram um retângulo só. */
    const open = tones.map(() => -1)
    for (let column = 0; column <= count; column++) {
      const x = (column + 0.5) * CELL
      const rim = column < count ? 1 - toBorder(inside, border, x, y) / RIM : 0
      const light = glow * GLOW_TONES + rim * RIM_TONES
      const tone = column < count ? Math.floor(light + BAYER[row % 8]![column % 8]!) : 0
      open.forEach((start, index) => {
        if (tone > index === start >= 0) return
        if (start >= 0) tones[index] += `M${at(start)} ${at(row)}H${at(column)}v${CELL}H${at(start)}z`
        open[index] = start >= 0 ? -1 : column
      })
    }
  }
  return tones
}

const at = (cell: number): number => Number((cell * CELL - MARGIN).toFixed(2))

type Inside = (x: number, y: number) => boolean

/** Diz se um ponto está dentro da silhueta, com a precisão de uma unidade do quadro. */
function silhouette({ body, round, lines, lineWidth }: Outline): Inside {
  const canvas = new OffscreenCanvas(SIZE, SIZE)
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.translate(MARGIN, MARGIN)
  context.lineCap = context.lineJoin = 'round'
  if (lines) {
    context.lineWidth = lineWidth
    context.stroke(new Path2D(lines))
  }
  context.lineWidth = round
  context.fill(new Path2D(body))
  if (round) context.stroke(new Path2D(body))
  const { data } = context.getImageData(0, 0, SIZE, SIZE)
  return (x, y) => data[(Math.floor(y) * SIZE + Math.floor(x)) * 4 + 3]! >= 128
}

/** Os pontos de fora que encostam na silhueta. */
function borderOf(inside: Inside): [x: number, y: number][] {
  const border: [number, number][] = []
  for (let y = 1.5; y < SIZE - 1; y++) {
    for (let x = 1.5; x < SIZE - 1; x++) {
      if (!inside(x, y) && (inside(x - 1, y) || inside(x + 1, y) || inside(x, y - 1) || inside(x, y + 1))) border.push([x, y])
    }
  }
  return border
}

/** A distância até o lado de fora, sem passar do alcance da luz da borda. */
function toBorder(inside: Inside, border: [number, number][], x: number, y: number): number {
  if (!inside(x, y)) return 0
  let nearest = RIM * RIM
  for (const [a, b] of border) nearest = Math.min(nearest, (a - x) ** 2 + (b - y) ** 2)
  return Math.sqrt(nearest)
}
