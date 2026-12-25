function hash(x: number, y: number): number {
  const value = Math.imul(x, 374761393) ^ Math.imul(y, 668265263)
  const mixed = Math.imul(value ^ (value >>> 13), 1274126177)
  return ((mixed ^ (mixed >>> 16)) >>> 0) / 2 ** 32
}

function noise(x: number, y: number): number {
  const left = Math.floor(x)
  const top = Math.floor(y)
  const smooth = (value: number) => value * value * (3 - 2 * value)
  const u = smooth(x - left)
  const v = smooth(y - top)
  const upper = hash(left, top) * (1 - u) + hash(left + 1, top) * u
  const lower = hash(left, top + 1) * (1 - u) + hash(left + 1, top + 1) * u
  return upper * (1 - v) + lower * v
}

/** Um porongo no chão: centro do bojo, raio e inclinação. */
interface Porongo {
  x: number
  y: number
  radius: number
  cos: number
  sin: number
}

/** Meia largura do porongo em cada altura: o bojo, a cintura e o pescoço, com o bojo de raio 1. */
function halfWidth(v: number): number {
  if (v < -1.72 || v > 1) return 0
  const body = Math.sqrt(Math.max(0, 1 - v * v))
  const neck = Math.sqrt(Math.max(0, 0.45 ** 2 - (v + 1.27) ** 2))
  const waist = v > -1.35 && v < 0 ? 0.34 : 0
  return (body ** 4 + neck ** 4 + waist ** 4) ** 0.25
}

/** Tom do porongo no ponto, ou undefined fora dele. */
function porongoTone(porongo: Porongo, x: number, y: number, sunX: number, dark: boolean): number | undefined {
  const dx = (x - porongo.x) / porongo.radius
  const dy = (y - porongo.y) / porongo.radius
  if (Math.abs(dx) > 2.6 || Math.abs(dy) > 2.6) return undefined
  const u = dx * porongo.cos + dy * porongo.sin
  const v = dy * porongo.cos - dx * porongo.sin
  // O cabinho, curvado para o lado.
  if (v < -1.66 && v > -2.2 && Math.abs(u - (v + 1.66) ** 2 * 0.9) < 0.09) return dark ? 0.75 : 0.9
  const width = halfWidth(v)
  if (!width || Math.abs(u) > width) {
    // Um respiro em volta separa o porongo das folhas.
    const near = halfWidth(Math.max(-1.7, Math.min(0.98, v)))
    return v > -1.85 && v < 1.12 && Math.abs(u) < near + 0.13 ? 0 : undefined
  }
  const normalX = u / width
  const normalY = (halfWidth(v - 0.05) - halfWidth(v + 0.05)) / 0.1
  const facing = Math.sqrt(1 - normalX * normalX)
  // A luz vem de cima, do lado do sol, girada para o eixo do porongo.
  const lightX = sunX > porongo.x ? 0.62 : -0.62
  const lightY = -0.5
  const along = lightX * porongo.cos + lightY * porongo.sin
  const down = lightY * porongo.cos - lightX * porongo.sin
  const lit = Math.max(0, (along * normalX + down * normalY + 0.6 * facing) / Math.hypot(1, normalY))
  return dark
    ? 0.1 + 0.88 * lit ** 1.4
    : 0.22 + 0.7 * (1 - Math.min(1, lit)) ** 1.4 + 0.5 * (1 - facing) ** 2
}

/**
 * Uma plantação de porongo ao nascer do sol: coxilhas ao fundo, fileiras que
 * convergem para o sol e os porongos maduros no chão.
 * Devolve a densidade de pontos em cada lugar; acima de 1 é o próprio sol.
 */
export function porongal(width: number, height: number, dark: boolean): (x: number, y: number) => number {
  const horizon = height * 0.7
  const depth = height - horizon
  const sunX = width * 0.93
  const sunY = horizon - height * 0.075
  const spacing = Math.max(110, width * 0.12)
  // Os porongos acompanham a altura da janela.
  const size = 21 * Math.max(0.8, Math.min(1.3, depth / 240))

  const porongos: Porongo[] = []
  for (const t of [0.3, 0.42, 0.56, 0.72, 0.9, 1.06]) {
    for (let row = -28; row <= 8; row++) {
      const seed = hash(row + 50, Math.round(t * 100))
      if (seed > 0.36) continue
      const tilt = (hash(row, Math.round(t * 77)) - 0.5) * 1.5
      const radius = size * t * (0.85 + seed)
      porongos.push({
        x: sunX + (row + 0.5 + (seed - 0.2) * 0.5) * spacing * t,
        y: horizon + t * depth * 0.93 - radius,
        radius,
        cos: Math.cos(tilt),
        sin: Math.sin(tilt)
      })
    }
  }
  porongos.reverse()

  const hill = (x: number, seed: number, base: number, swell: number) =>
    horizon - height * (base + swell * (noise(x / (width * 0.24) + seed, seed) - 0.5))

  // Quem desenha percorre linha a linha: em cada uma, só os porongos que a alcançam são testados.
  let line = NaN
  let close: Porongo[] = []
  // O relevo só depende da coluna.
  const hills = new Map<number, { near: number; far: number }>()
  const hillsAt = (x: number) => {
    let found = hills.get(x)
    if (!found) hills.set(x, (found = { near: hill(x, 3.7, 0.035, 0.09), far: hill(x, 9.2, 0.085, 0.12) }))
    return found
  }

  return (x, y) => {
    if (y !== line) {
      line = y
      close = porongos.filter((porongo) => Math.abs((y - porongo.y) / porongo.radius) <= 2.6)
    }
    for (const porongo of close) {
      const tone = porongoTone(porongo, x, y, sunX, dark)
      if (tone !== undefined) return tone
    }
    const fromSun = Math.hypot(x - sunX, y - sunY)
    const reach = Math.exp(-fromSun / (width * 0.34))

    if (y > horizon) {
      const t = (y - horizon) / depth
      const across = (x - sunX) / (t * spacing)
      // Folhagem alta sobre cada fileira, terra limpa entre elas.
      const ridge = 0.5 + 0.5 * Math.cos(across * 2 * Math.PI)
      const leaves = 0.6 * noise(across * 9, 14 / (t + 0.08)) + 0.4 * noise(x / 7, y / 5)
      const plants = Math.max(0, ridge * 0.75 + leaves * 0.7 - 0.62)
      return plants * (0.35 + 0.9 * reach) + 0.025
    }

    const { near, far } = hillsAt(x)
    if (y > near) {
      const below = y - near
      const stripes = 0.5 + 0.5 * Math.sin(below / 3.2 + x / 90)
      return (0.2 + 0.6 * reach) * Math.exp(-below / 5) + 0.16 * stripes * (0.4 + reach)
    }
    if (y > far) {
      const below = y - far
      return (0.16 + 0.5 * reach) * Math.exp(-below / 5) + (0.03 + 0.14 * reach) * Math.exp(-below / 40)
    }
    if (fromSun < height * 0.06) return 1.3
    const above = far - y
    return 0.62 * Math.exp(-(fromSun - height * 0.06) / 46) + (0.03 + 0.2 * reach) * Math.exp(-above / 70)
  }
}
