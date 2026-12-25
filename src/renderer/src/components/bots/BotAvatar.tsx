import { useId } from 'react'
import type { Avatar } from '../../../../shared/avatar'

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

/** O olho, com o centro na origem. */
const EYE = { x: -5.6, y: -11, width: 11.2, height: 22, rx: 5.6 }

/** Um bot desenhado: a silhueta com volume e luz na cor escolhida, com olhos que podem seguir o ponteiro. */
export function BotAvatar({ avatar: { shape, color } }: { avatar: Avatar }) {
  const id = useId()
  const { body, round = 0, lines, face } = DRAWINGS[shape]
  const [x, y, scale = 1] = face
  const ink = `url(#${id}-ink)`
  return (
    <svg className={`bot-avatar ink-${color}`} viewBox="0 0 100 100" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <defs>
        {/* Na medida do quadro, para a silhueta, o contorno e os traços dividirem o mesmo degradê. */}
        <linearGradient id={`${id}-ink`} gradientUnits="userSpaceOnUse" x1="50" y1="8" x2="50" y2="94">
          <stop offset="0.25" stopColor="var(--ink)" />
          <stop offset="1" stopColor="var(--ink-low)" />
        </linearGradient>
        <linearGradient id={`${id}-eye`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0.35" stopColor="var(--eye)" />
          <stop offset="1" stopColor="color-mix(in srgb, var(--eye) 78%, var(--ink-low))" />
        </linearGradient>
        <radialGradient id={`${id}-pool`}>
          {/* Vários degraus, para a luz não ter uma borda. */}
          {[0.9, 0.62, 0.34, 0.14, 0.04, 0].map((opacity, step) => (
            <stop key={step} offset={step / 5} stopColor="var(--ink)" stopOpacity={opacity} />
          ))}
        </radialGradient>
        {/* A luz que entra pela borda: forte no contorno, some para dentro. */}
        <filter id={`${id}-rim`} x="-10%" y="-10%" width="120%" height="120%" colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceAlpha" stdDeviation="2.4" result="soft" />
          <feComposite in="SourceAlpha" in2="soft" operator="out" result="edge" />
          <feFlood floodColor="var(--rim)" />
          <feComposite in2="edge" operator="in" result="light" />
          <feMerge>
            <feMergeNode in="SourceGraphic" />
            <feMergeNode in="light" />
          </feMerge>
        </filter>
      </defs>
      <ellipse className="pool" cx="50" cy="107" rx="40" ry="9" fill={`url(#${id}-pool)`} />
      <g className="figure">
        <g className="body" filter={`url(#${id}-rim)`}>
          {lines && <path d={lines} stroke={ink} strokeWidth={shape === 'cacto' ? 12 : 8} />}
          <path d={body} fill={ink} stroke={ink} strokeWidth={round} />
        </g>
        <g transform={`translate(${x} ${y}) scale(${scale})`}>
          <g className="eyes">
            <g className="gaze">
              {[-11.5, 11.5].map((side) => (
                <g key={side} transform={`translate(${side} 0) rotate(9)`}>
                  <rect className="eye-shade" {...EYE} y={EYE.y + 1.5} />
                  <rect {...EYE} fill={`url(#${id}-eye)`} />
                </g>
              ))}
            </g>
          </g>
        </g>
      </g>
    </svg>
  )
}
