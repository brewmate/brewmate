import type { Avatar } from '@brewmate/contracts/avatar'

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
function around(radius: (angle: number) => number, steps = 120): string {
  const points = Array.from({ length: steps }, (_, step) => {
    const angle = (step / steps) * Math.PI * 2 - Math.PI / 2
    const r = radius(angle + Math.PI / 2)
    return `${(50 + r * Math.cos(angle)).toFixed(1)} ${(50 + r * Math.sin(angle)).toFixed(1)}`
  })
  return `M${points.join('L')}Z`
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
    body: 'M86 12C90 44 84 88 44 88C22 88 12 72 14 56C18 26 52 12 86 12Z',
    round: 6,
    lines: 'M26 78L10 92',
    face: [50, 54]
  },
  gota: {
    body: 'M50 8C58 24 82 42 82 62C82 81 68 92 50 92C32 92 18 81 18 62C18 42 42 24 50 8Z',
    round: 6,
    face: [50, 63]
  },
  sol: { body: around((a) => 40 + 5.5 * Math.cos(a * 12)), round: 3, face: [50, 50] },
  nuvem: {
    body: 'M26 80C12 80 6 70 8 60C10 51 17 47 24 47C24 30 36 20 50 20C63 20 72 28 75 40C87 40 94 49 94 60C94 72 86 80 74 80Z',
    round: 4,
    face: [50, 57]
  },
  flor: { body: around((a) => 36 + 9 * Math.abs(Math.cos(a * 2.5))), round: 5, face: [50, 50] },
  cogumelo: {
    body: 'M50 9C74 9 91 26 91 44C91 56 82 60 66 60H34C18 60 9 56 9 44C9 26 26 9 50 9ZM36 58H64C62 70 66 76 68 82C70 89 65 92 50 92C35 92 30 89 32 82C34 76 38 70 36 58Z',
    round: 4,
    face: [50, 39]
  },
  estrela: { body: around((a) => 34 + 9 * Math.cos(a * 5)), round: 10, face: [50, 51] },
  pedra: {
    body: 'M30 18C46 8 74 12 84 28C94 44 92 70 78 82C62 94 32 92 18 78C6 64 12 30 30 18Z',
    round: 2,
    face: [50, 51]
  },
  favo: { body: 'M50 14L81 32V68L50 86L19 68V32Z', round: 15, face: [50, 50] },
  chaleira: {
    body: 'M30 38H66C76 38 80 50 80 64C80 80 76 88 66 88H30C20 88 16 80 16 64C16 50 20 38 30 38ZM76 56L92 40L95 44L80 74Z',
    round: 6,
    lines: 'M28 36C28 10 68 10 68 36',
    face: [47, 63]
  },
  bergamota: {
    body: 'M50 26C74 22 90 38 90 58C90 78 72 91 50 91C28 91 10 78 10 58C10 38 26 22 50 26ZM51 25C52 12 64 6 78 9C76 21 64 27 51 25Z',
    round: 3,
    face: [50, 59]
  },
  cacto: {
    body: 'M27 92V34C27 2 73 2 73 34V92Z',
    round: 4,
    lines: 'M27 72H20Q12 72 12 64V54M73 64H80Q88 64 88 56V44',
    face: [50, 42, 0.92]
  }
}

/** Um bot desenhado: a silhueta na cor escolhida, com olhos que podem seguir o ponteiro. */
export function BotAvatar({ avatar: { shape, color } }: { avatar: Avatar }) {
  const { body, round = 0, lines, face } = DRAWINGS[shape]
  const [x, y, scale = 1] = face
  return (
    <svg
      className={`bot-avatar ink-${color}`}
      viewBox="0 0 100 100"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={body} fill="var(--ink)" stroke="var(--ink)" strokeWidth={round} />
      {lines && <path d={lines} stroke="var(--ink)" strokeWidth={shape === 'cacto' ? 12 : 8} />}
      <g transform={`translate(${x} ${y}) scale(${scale})`}>
        <g className="eyes">
          <path className="gaze" d="M-9.5 -5.5V5.5M9.5 -5.5V5.5" stroke="#0b0b0c" strokeWidth={9.5} />
        </g>
      </g>
    </svg>
  )
}
