import { Dices } from 'lucide-react'
import { COLORS, randomAvatar, SHAPES, type Avatar } from '../../shared/avatar'
import { BotAvatar } from './BotAvatar'

type Props = { value: Avatar; onChange: (avatar: Avatar) => void }

/** Forma e cor do bot. São opções de rádio, então as setas do teclado passeiam por elas. */
export function AvatarPicker({ value, onChange }: Props) {
  return (
    <div className="avatar-picker">
      <div className="avatar-shapes" role="radiogroup" aria-label="Forma">
        {SHAPES.map((shape) => (
          <label key={shape} title={SHAPE_NAME[shape]}>
            <input
              type="radio"
              name="avatar-shape"
              aria-label={SHAPE_NAME[shape]}
              checked={value.shape === shape}
              onChange={() => onChange({ ...value, shape })}
            />
            <BotAvatar avatar={{ ...value, shape }} />
          </label>
        ))}
        <button type="button" title="Sortear" aria-label="Sortear" onClick={() => onChange(another(value))}>
          <Dices />
        </button>
      </div>
      <div className="avatar-colors" role="radiogroup" aria-label="Cor">
        {COLORS.map((color) => (
          <label key={color} title={COLOR_NAME[color]}>
            <input
              type="radio"
              name="avatar-color"
              aria-label={COLOR_NAME[color]}
              checked={value.color === color}
              onChange={() => onChange({ ...value, color })}
            />
            <span className={`ink-${color}`} />
          </label>
        ))}
      </div>
    </div>
  )
}

/** Um sorteio que sempre muda a forma, para o clique nunca parecer sem efeito. */
function another(current: Avatar): Avatar {
  const next = randomAvatar()
  return next.shape === current.shape ? another(current) : next
}

const SHAPE_NAME: Record<Avatar['shape'], string> = {
  cuia: 'Cuia',
  porongo: 'Porongo',
  folha: 'Folha',
  gota: 'Gota',
  sol: 'Sol',
  nuvem: 'Nuvem',
  flor: 'Flor',
  cogumelo: 'Cogumelo',
  estrela: 'Estrela',
  pedra: 'Pedra',
  favo: 'Favo',
  chaleira: 'Chaleira',
  bergamota: 'Bergamota',
  cacto: 'Cacto'
}

const COLOR_NAME: Record<Avatar['color'], string> = {
  papel: 'Papel',
  barro: 'Barro',
  vermelho: 'Vermelho',
  laranja: 'Laranja',
  amarelo: 'Amarelo',
  erva: 'Erva',
  menta: 'Menta',
  azul: 'Azul',
  roxo: 'Roxo',
  rosa: 'Rosa',
  cinza: 'Cinza'
}
