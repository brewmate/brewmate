import type { ImageAttachment, ImageType } from '@brewmate/contracts/types'
import { t } from '@brewmate/shared/i18n'

const MAX_SIDE = 1568
const THUMB_SIDE = 240
const MAX_PNG_CHARS = 4_000_000

export const isImage = (file: File): boolean => /^image\/(png|jpeg|webp|gif)$/.test(file.type)

/** Reduz ao tamanho que os modelos aproveitam e faz a miniatura da thread. */
export async function readImage(file: File): Promise<ImageAttachment> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(t('Could not read the image {name}.', { name: file.name }))
  })
  const thumb = draw(bitmap, THUMB_SIDE).toDataURL('image/webp', 0.8)
  const canvas = draw(bitmap, MAX_SIDE)
  bitmap.close()
  const png = file.type === 'image/jpeg' ? undefined : canvas.toDataURL('image/png')
  const type: ImageType = png && png.length <= MAX_PNG_CHARS ? 'image/png' : 'image/jpeg'
  const url = type === 'image/png' ? png! : canvas.toDataURL('image/jpeg', 0.88)
  return { type, data: url.slice(url.indexOf(',') + 1), thumb }
}

function draw(bitmap: ImageBitmap, maxSide: number): HTMLCanvasElement {
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return canvas
}
