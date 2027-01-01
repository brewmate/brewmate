import { Dices } from 'lucide-react'
import type { CSSProperties } from 'react'
import { COLORS, isCustomColor, randomAvatar, SHAPES, type Avatar } from '../../../../shared/avatar'
import { BotAvatar } from './BotAvatar'
import { t, type Label } from '../../../../shared/i18n'
import { Button } from '../ui/Button'

type Props = { value: Avatar; onChange: (avatar: Avatar) => void }

/** Estilo, forma e cor do bot. São opções de rádio, então as setas do teclado passeiam por elas. */
export function AvatarPicker({ value, onChange }: Props) {
  return (
    <div className="avatar-picker">
      <div className="avatar-style" role="radiogroup" aria-label={t('Style')}>
        {[false, true].map((terminal) => (
          <label key={String(terminal)}>
            <input
              type="radio"
              name="avatar-style"
              checked={(value.terminal === true) === terminal}
              onChange={() => onChange({ ...value, terminal })}
            />
            {terminal ? 'Terminal' : 'Dither'}
          </label>
        ))}
      </div>
      <div className="avatar-shapes" role="radiogroup" aria-label={t('Shape')}>
        {SHAPES.map((shape) => (
          <label key={shape} title={t(SHAPE_NAME[shape])}>
            <input
              type="radio"
              name="avatar-shape"
              aria-label={t(SHAPE_NAME[shape])}
              checked={value.shape === shape}
              onChange={() => onChange({ ...value, shape })}
            />
            <BotAvatar avatar={{ ...value, shape }} />
          </label>
        ))}
        <Button type="button" title={t('Shuffle')} aria-label={t('Shuffle')} onClick={() => onChange(another(value))}>
          <Dices />
        </Button>
      </div>
      <div className="avatar-colors" role="radiogroup" aria-label={t('Color')}>
        {COLORS.map((color) => (
          <label key={color} title={t(COLOR_NAME[color])}>
            <input
              type="radio"
              name="avatar-color"
              aria-label={t(COLOR_NAME[color])}
              checked={value.color === color}
              onChange={() => onChange({ ...value, color })}
            />
            <span className={`ink-${color}`} />
          </label>
        ))}
        <label title={t('Custom color')}>
          <input
            type="color"
            aria-label={t('Custom color')}
            value={isCustomColor(value.color) ? value.color : '#2fd8c4'}
            onChange={(event) => onChange({ ...value, color: event.target.value as `#${string}` })}
          />
          <span
            className={isCustomColor(value.color) ? 'custom-color chosen' : 'custom-color'}
            style={isCustomColor(value.color) ? ({ '--custom': value.color } as CSSProperties) : undefined}
          />
        </label>
      </div>
    </div>
  )
}

/** Um sorteio que sempre muda a forma, para o clique nunca parecer sem efeito. */
function another(current: Avatar): Avatar {
  const next = { ...current, ...randomAvatar() }
  return next.shape === current.shape ? another(current) : next
}

const SHAPE_NAME: Record<Avatar['shape'], Label> = {
  cuia: 'Mate cup',
  porongo: 'Gourd',
  folha: 'Leaf',
  gota: 'Drop',
  sol: 'Sun',
  nuvem: 'Cloud',
  flor: 'Flower',
  cogumelo: 'Mushroom',
  estrela: 'Star',
  pedra: 'Stone',
  favo: 'Honeycomb',
  chaleira: 'Kettle',
  bergamota: 'Tangerine',
  cacto: 'Cactus'
}

const COLOR_NAME: Record<(typeof COLORS)[number], Label> = {
  papel: 'Paper',
  barro: 'Clay',
  vermelho: 'Red',
  laranja: 'Orange',
  amarelo: 'Yellow',
  erva: 'Yerba',
  menta: 'Mint',
  azul: 'Blue',
  roxo: 'Purple',
  rosa: 'Pink',
  cinza: 'Gray'
}
