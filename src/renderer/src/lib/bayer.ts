/** Matriz de Bayer 8×8: o limiar de cada ponto, que transforma tons contínuos em pontilhado. */
export const BAYER = (() => {
  let matrix = [[0]]
  while (matrix.length < 8) {
    const rows = (add: [number, number]) =>
      matrix.map((row) => add.flatMap((offset) => row.map((value) => value * 4 + offset)))
    matrix = [...rows([0, 2]), ...rows([3, 1])]
  }
  return matrix.map((row) => row.map((value) => (value + 0.5) / 64))
})()
