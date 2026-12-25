import type { MouseEvent } from 'react'
import { t } from '../../../../shared/i18n'

type Props = { stopping: boolean; onStop: () => void }

/** Ocupa o lugar do botão de enviar enquanto o agente trabalha. */
export function StopButton({ stopping, onStop }: Props) {
  const label = stopping ? t('Stopping…') : t('Stop')
  const click = (event: MouseEvent) => {
    // O segundo clique de um clique duplo em "Enviar" cairia aqui e cancelaria o turno novo.
    if (event.detail < 2) onStop()
  }
  return (
    <button
      className="round stop"
      title={stopping ? label : t('Stop (Esc)')}
      aria-label={label}
      aria-busy={stopping}
      disabled={stopping}
      // Mantém o cursor na caixa de texto.
      onPointerDown={(event) => event.preventDefault()}
      onClick={click}
    >
      <svg viewBox="0 0 12 12" aria-hidden>
        <rect x="1.5" y="1.5" width="9" height="9" rx="2" />
      </svg>
    </button>
  )
}
