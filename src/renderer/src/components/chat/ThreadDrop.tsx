import { useEffect, useRef, useState } from 'react'
import { useDraggedThread } from '../../lib/threadDrag'
import { t } from '../../../../shared/i18n'

export type Side = 'left' | 'right'

type Props = {
  /** As threads à vista, da esquerda para a direita; nenhuma nas outras telas. */
  shown: string[]
  /** Sem lado, a thread abre sozinha. */
  onDrop: (id: string, side?: Side) => void
}

/** Recebe a thread arrastada para o elemento em volta e mostra onde ela vai abrir. Na caixa de mensagem, quem a recebe é a caixa. */
export function ThreadDrop({ shown, onDrop }: Props) {
  const dragged = useDraggedThread()
  const marker = useRef<HTMLSpanElement>(null)
  const [over, setOver] = useState<Side | 'all'>()
  const latest = useRef({ shown, onDrop })
  latest.current = { shown, onDrop }

  useEffect(() => {
    const area = marker.current?.parentElement
    if (!area || !dragged) return
    const placeOf = (event: DragEvent): Side | 'all' | undefined => {
      if (event.target instanceof Element && event.target.closest('.composer')) return
      const { shown } = latest.current
      if (shown.length === 0) return 'all'
      const { left, width } = area.getBoundingClientRect()
      const side = event.clientX < left + width / 2 ? 'left' : 'right'
      // Onde ela já está, não há o que mudar.
      const there = shown.length === 1 ? shown[0] : shown[side === 'left' ? 0 : 1]
      return there === dragged ? undefined : side
    }
    const onOver = (event: DragEvent) => {
      const place = placeOf(event)
      setOver(place)
      if (!place) return
      event.preventDefault()
      event.dataTransfer!.dropEffect = 'move'
    }
    const onLeave = (event: DragEvent) => {
      if (!(event.relatedTarget instanceof Node && area.contains(event.relatedTarget))) setOver(undefined)
    }
    const drop = (event: DragEvent) => {
      const place = placeOf(event)
      if (!place) return
      event.preventDefault()
      latest.current.onDrop(dragged, place === 'all' ? undefined : place)
    }
    area.addEventListener('dragover', onOver)
    area.addEventListener('dragleave', onLeave)
    area.addEventListener('drop', drop)
    return () => {
      area.removeEventListener('dragover', onOver)
      area.removeEventListener('dragleave', onLeave)
      area.removeEventListener('drop', drop)
      setOver(undefined)
    }
  }, [dragged])

  return (
    <span ref={marker} className={`thread-drop ${over ?? ''}`} aria-hidden>
      {over && <span>{over === 'all' ? t('Open here') : over === 'left' ? t('Open on the left') : t('Open on the right')}</span>}
    </span>
  )
}
