import { useId, type CSSProperties } from 'react'
import { isCustomColor, type Avatar } from '../../../../shared/avatar'
import { MARGIN, shade } from '../../lib/shading'

type Drawing = {
  /** Silhueta num quadro de 100 × 100; os cantos são arredondados pelo contorno. */
  body: string
  /** Contorno da mesma cor, que engorda e arredonda a silhueta. */
  round?: number
  /** Partes finas, desenhadas só com traço. */
  lines?: string
  /** Centro e tamanho dos olhos. */
  face: [x: number, y: number, scale?: number]
}

/** Uma volta em que o raio varia com o ângulo: flor, sol e estrela saem daqui. */
function around(radius: (angle: number) => number, steps = 240): string {
  const points = Array.from({ length: steps }, (_, step) => {
    const angle = (step / steps) * Math.PI * 2 - Math.PI / 2
    const r = radius(angle + Math.PI / 2)
    return `${(50 + r * Math.cos(angle)).toFixed(1)} ${(50 + r * Math.sin(angle)).toFixed(1)}`
  })
  return `M${points.join('L')}Z`
}

/** Um polígono de cantos macios: em cada um, a curva começa no meio do caminho até o vizinho. */
function rounded(points: [number, number][], softness = 0.36): string {
  const toward = ([x, y]: [number, number], [a, b]: [number, number]) =>
    `${(x + (a - x) * softness).toFixed(1)} ${(y + (b - y) * softness).toFixed(1)}`
  const corners = points.map((point, index) => {
    const [before, after] = [points.at(index - 1)!, points[(index + 1) % points.length]!]
    return `${toward(point, before)}Q${point.join(' ')} ${toward(point, after)}`
  })
  return `M${corners.join('L')}Z`
}

const DRAWINGS: Record<Avatar['shape'], Drawing> = {
  cuia: {
    body: 'M28 40C40 42 60 42 72 40C72 50 84 56 84 70C84 86 68 92 50 92C32 92 16 86 16 70C16 56 28 50 28 40ZM27 29H73C78 29 78 39 73 39H27C22 39 22 29 27 29Z',
    round: 4,
    lines: 'M58 28L66 14Q68 10 73 9L82 7',
    face: [50, 69]
  },
  porongo: {
    body: 'M66 8C74 10 72 17 66 19C56 22 56 32 62 40C70 49 84 56 84 71C84 86 69 93 50 93C31 93 16 86 16 71C16 57 27 52 34 42C42 30 42 4 66 8Z',
    round: 4,
    face: [50, 69]
  },
  folha: {
    body: 'M80 13C87 13 88 14 88 21C88 56 80 88 46 88C24 88 13 73 14 57C17 28 48 13 80 13Z',
    round: 5,
    lines: 'M27 77L12 91',
    face: [51, 53]
  },
  gota: {
    body: 'M43 14C46 7 54 7 57 14C64 30 84 44 84 63C84 81 69 92 50 92C31 92 16 81 16 63C16 44 36 30 43 14Z',
    round: 3,
    face: [50, 62]
  },
  sol: { body: around((a) => 43 + 3.4 * Math.cos(a * 12)), round: 2, face: [50, 50] },
  nuvem: {
    body: 'M27 81C13 81 5 72 6 60C7 50 14 44 22 44C27 44 28 42 29 38C32 26 40 19 51 19C62 19 70 26 73 35C75 40 76 41 80 42C89 44 95 51 95 61C95 73 86 81 74 81Z',
    round: 3,
    face: [50, 56]
  },
  flor: { body: around((a) => 42.5 + 4.6 * Math.cos(a * 6) - 0.7 * Math.cos(a * 12)), round: 2, face: [50, 50] },
  cogumelo: {
    body: 'M50 9C74 9 91 26 91 44C91 56 82 60 66 60H34C18 60 9 56 9 44C9 26 26 9 50 9ZM36 58H64C62 70 66 76 68 82C70 89 65 92 50 92C35 92 30 89 32 82C34 76 38 70 36 58Z',
    round: 4,
    face: [50, 39]
  },
  estrela: { body: around((a) => 39.5 + 8.6 * Math.cos(a * 5) + 1.4 * Math.cos(a * 10)), round: 2, face: [50, 52] },
  pedra: {
    body: 'M30 18C46 8 74 12 84 28C94 44 92 70 78 82C62 94 32 92 18 78C6 64 12 30 30 18Z',
    round: 2,
    face: [50, 51]
  },
  favo: { body: rounded([[50, 5], [89, 28], [89, 72], [50, 95], [11, 72], [11, 28]]), round: 2, face: [50, 50] },
  chaleira: {
    body: 'M34 38H62C76 38 81 52 81 66C81 82 76 90 62 90H34C20 90 15 82 15 66C15 52 20 38 34 38ZM74 62C83 60 84 49 91 42C95 40 98 43 96 48C90 60 90 76 76 81Z',
    round: 3,
    lines: 'M29 40C29 8 67 8 67 40',
    face: [47, 64]
  },
  bergamota: {
    body: 'M50 26C74 22 90 38 90 58C90 78 72 91 50 91C28 91 10 78 10 58C10 38 26 22 50 26ZM51 25C52 12 64 6 78 9C76 21 64 27 51 25Z',
    round: 3,
    face: [50, 59]
  },
  cacto: {
    body: 'M26 78V34C26 2 74 2 74 34V78C74 88 69 92 60 92H40C31 92 26 88 26 78Z',
    round: 2,
    lines: 'M27 73H21Q11 73 11 63V55M73 64H79Q89 64 89 54V45',
    face: [50, 42, 0.95]
  }
}

/** A luz de cada forma, calculada na primeira vez que ela aparece; a cor vem do CSS. */
const shades = new Map<Avatar['shape'], string[]>()
function shadesOf(shape: Avatar['shape']): string[] {
  const { body, round = 0, lines } = DRAWINGS[shape]
  const known = shades.get(shape) ?? shade({ body, round, lines, lineWidth: lineWidthOf(shape) })
  shades.set(shape, known)
  return known
}

/** A distância entre os diodos da tela de terminal, acesos ou apagados. */
const PITCH = 2.85
/** Quanto o contorno engorda por baixo: metade disso aparece, como o aro da tela. */
const EDGE = 3

const lineWidthOf = (shape: Avatar['shape']): number => (shape === 'cacto' ? 12 : 8)

/** O olho, com o centro na origem. */
const EYE = { x: -5.6, y: -11, width: 11.2, height: 22, rx: 5.6 }

/** O degradê de uma cor escolhida à mão; sobre uma cor clara, os olhos escurecem. */
function customInk(color: string): CSSProperties {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)) as [number, number, number]
  const light = 0.299 * r + 0.587 * g + 0.114 * b > 186
  return { '--ink': color, '--ink-low': `color-mix(in oklab, ${color} 62%, #fff)`, ...(light && { '--eye': '#1f2350' }) } as CSSProperties
}

/** Um bot desenhado: a silhueta com a luz em pontos na cor escolhida, com olhos que podem seguir o ponteiro. */
export function BotAvatar({ avatar: { shape, color, terminal } }: { avatar: Avatar }) {
  const id = useId()
  const { body, round = 0, lines, face } = DRAWINGS[shape]
  const [x, y, scale = 1] = face
  const frame = { x: -MARGIN, y: -MARGIN, width: 100 + 2 * MARGIN, height: 100 + 2 * MARGIN }
  return (
    <svg style={isCustomColor(color) ? customInk(color) : undefined} className={`bot-avatar ink-${color}${terminal ? ' terminal' : ''}`} viewBox="0 0 100 100" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <defs>
        <linearGradient id={`${id}-eye`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.35" stopColor="var(--eye)" />
          <stop offset="1" stopColor="color-mix(in srgb, var(--eye) 78%, var(--ink-low))" />
        </linearGradient>
        {/* O contorno fica liso: os pontos passam dele e a máscara corta. */}
        <mask id={`${id}-shape`} maskUnits="userSpaceOnUse" {...frame}>
          {lines && <path d={lines} stroke="#fff" strokeWidth={lineWidthOf(shape)} />}
          <path d={body} fill="#fff" stroke="#fff" strokeWidth={round} />
        </mask>
        {terminal && (
          <>
            {/* Os diodos apagados da tela e os acesos dos olhos, na mesma grade. */}
            <pattern id={`${id}-off`} patternUnits="userSpaceOnUse" x={EYE.x} y={EYE.y} width={PITCH} height={PITCH}>
              <circle cx={PITCH / 2} cy={PITCH / 2} r="0.8" fill="var(--off)" />
            </pattern>
            <pattern id={`${id}-led`} patternUnits="userSpaceOnUse" x={EYE.x} y={EYE.y} width={PITCH} height={PITCH}>
              <circle cx={PITCH / 2} cy={PITCH / 2} r="1.15" fill="var(--led)" />
            </pattern>
            {/* O aro de metal pega a luz por cima e, de leve, por baixo. */}
            <linearGradient id={`${id}-rim`} gradientUnits="userSpaceOnUse" x1="20" y1="0" x2="70" y2="100">
              <stop offset="0" stopColor="#c9dbe4" />
              <stop offset="0.28" stopColor="#566873" />
              <stop offset="0.7" stopColor="#1f2a31" />
              <stop offset="1" stopColor="#7d929e" />
            </linearGradient>
            <linearGradient id={`${id}-glass`} gradientUnits="userSpaceOnUse" x1="30" y1="0" x2="55" y2="70">
              <stop offset="0" stopColor="#fff" stopOpacity="0.13" />
              <stop offset="0.75" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
            <filter id={`${id}-glow`} x="-100%" y="-60%" width="300%" height="220%">
              <feGaussianBlur stdDeviation="2.6" />
            </filter>
          </>
        )}
      </defs>
      <g className="figure">
        {/* No terminal, a própria forma é a tela: o aro é o contorno dela, engordado por baixo. */}
        {terminal && (
          <g className="edge" stroke={`url(#${id}-rim)`} fill={`url(#${id}-rim)`}>
            {lines && <path d={lines} strokeWidth={lineWidthOf(shape) + EDGE} />}
            <path d={body} strokeWidth={round + EDGE} />
          </g>
        )}
        <g mask={`url(#${id}-shape)`}>
          <rect {...frame} className="base" fill="var(--ink)" />
          {!terminal && shadesOf(shape).map((dots, tone) => (
            <path key={tone} className={`tone-${tone + 1}`} d={dots} />
          ))}
          {terminal && (
            <>
              <rect {...frame} fill={`url(#${id}-off)`} />
              <rect {...frame} fill={`url(#${id}-glass)`} />
            </>
          )}
        </g>
        <g transform={`translate(${x} ${y}) scale(${scale})`}>
          <g className="eyes">
            <g className="gaze">
              {[-11.5, 11.5].map((side) => (
                <g key={side} transform={`translate(${side} 0)`}>
                  {terminal ? (
                    <>
                      {/* O brilho que vaza, um fundo que segura a cor nas miniaturas e os diodos. */}
                      <rect {...EYE} fill="var(--led-back)" opacity="0.7" filter={`url(#${id}-glow)`} />
                      <rect {...EYE} fill="var(--led-back)" opacity="0.38" />
                      <rect {...EYE} fill={`url(#${id}-led)`} />
                    </>
                  ) : (
                    <>
                      <rect className="eye-shade" {...EYE} y={EYE.y + 1.5} />
                      <rect {...EYE} fill={`url(#${id}-eye)`} />
                    </>
                  )}
                </g>
              ))}
            </g>
          </g>
        </g>
      </g>
    </svg>
  )
}
