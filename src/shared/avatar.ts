/** O desenho de um bot: uma forma e uma cor, guardadas pelo nome. */
export const SHAPES = [
  'cuia', 'porongo', 'folha', 'gota', 'sol', 'nuvem', 'flor',
  'cogumelo', 'estrela', 'pedra', 'favo', 'chaleira', 'bergamota', 'cacto'
] as const
export const COLORS = [
  'papel', 'barro', 'vermelho', 'laranja', 'amarelo', 'erva', 'menta', 'azul', 'roxo', 'rosa', 'cinza'
] as const

export type Avatar = {
  shape: (typeof SHAPES)[number]
  /** Uma das cores prontas ou uma escolhida à mão, em #rrggbb. */
  color: (typeof COLORS)[number] | `#${string}`
  /** A variação de terminal antigo: a própria forma é a tela, numa cor só. */
  terminal?: boolean
}

export const isCustomColor = (color: unknown): color is `#${string}` => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)

export const isAvatar = (value: unknown): value is Avatar => {
  const { shape, color } = (value ?? {}) as Partial<Avatar>
  return SHAPES.includes(shape!) && (COLORS.includes(color as (typeof COLORS)[number]) || isCustomColor(color))
}

const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!

export const randomAvatar = (): Avatar => ({ shape: pick(SHAPES), color: pick(COLORS) })

/** O desenho escolhido ou, sem um, sempre o mesmo para o mesmo bot. */
export function avatarOf({ id, avatar }: { id: string; avatar?: Avatar }): Avatar {
  return isAvatar(avatar) ? avatar : fromSeed(id)
}

function fromSeed(seed: string): Avatar {
  let hash = 7
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return {
    shape: SHAPES[hash % SHAPES.length]!,
    color: COLORS[Math.floor(hash / SHAPES.length) % COLORS.length]!
  }
}
