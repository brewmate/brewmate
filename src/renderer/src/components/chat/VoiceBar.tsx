import { Mic } from 'lucide-react'
import { useEffect, useRef, type RefObject } from 'react'
import type { Voice } from '../../hooks/useVoice'
import { Option, Picker } from '../ui/Picker'
import { locale as interfaceLocale, t } from '../../../../shared/i18n'
import { Button } from '../ui/Button'

/** Largura de cada barra e do vão até a próxima, em pixels de CSS. */
const BAR = 2
const GAP = 2

function languageName(tag: string): string {
  const name = new Intl.DisplayNames([interfaceLocale()], { type: 'language' }).of(tag) ?? tag
  return name[0]!.toUpperCase() + name.slice(1)
}

type Props = {
  voice: Voice
  onPicked: () => void
  /** Uma fala longa só é descartada depois de confirmar. */
  discarding: boolean
  onKeep: () => void
}

/** O que aparece durante o ditado: de qual microfone vem o som, a faixa de áudio e o idioma. */
export function VoiceBar({ voice, onPicked, discarding, onKeep }: Props) {
  const { phase, progress, label, microphones, microphone, locales, locale, seconds } = voice
  const message = {
    starting: t('Preparing…'),
    download: t('Downloading language… {percent}%', { percent: Math.round(progress * 100) }),
    finishing: undefined,
    listening: undefined,
    off: undefined
  }[phase]
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  if (discarding) {
    return (
      <div
        className="composer-row voice-bar"
        role="alertdialog"
        aria-label={t('Discard what you said?')}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          event.stopPropagation()
          onKeep()
        }}
      >
        <span className="voice-message truncate">{t('Discard what you said?')}</span>
        <time className="voice-time">{time}</time>
        <Button type="button" autoFocus onClick={onKeep}>
          {t('Keep dictating')}
        </Button>
        <Button type="button" variant="danger" onClick={voice.cancel}>
          {t('Discard')}
        </Button>
      </div>
    )
  }
  return (
    <div className="composer-row voice-bar">
      <Picker
        name={t('Microphone')}
        value={label}
        title={t('Microphone in use: {name}', { name: label })}
        align="left"
        version={microphones}
        button={
          <>
            <Mic />
            <span className="truncate">{label || t('Microphone')}</span>
          </>
        }
      >
        {(close) =>
          [{ id: undefined, label: t('System default') }, ...microphones].map(({ id, label }) => (
            <Option
              key={id ?? ''}
              checked={id === (microphones.some((other) => other.id === microphone) ? microphone : undefined)}
              title={label}
              onPick={() => {
                close()
                onPicked()
                voice.chooseMicrophone(id)
              }}
            />
          ))
        }
      </Picker>
      {message ? <span className="voice-message truncate" role="status">{message}</span> : <Waveform levels={voice.levels} />}
      <time className="voice-time">{time}</time>
      <Picker name={t('Language you speak')} value={locale} title={t('Language you speak')} button={locale.split('-')[0]!.toUpperCase()}>
        {(close) =>
          [...locales]
            .map((tag) => ({ tag, name: languageName(tag) }))
            .sort((a, b) => Number(b.tag === locale) - Number(a.tag === locale) || a.name.localeCompare(b.name))
            .map(({ tag, name }) => (
              <Option
                key={tag}
                checked={tag === locale}
                title={name}
                onPick={() => {
                  close()
                  onPicked()
                  if (tag !== locale) voice.chooseLocale(tag)
                }}
              />
            ))
        }
      </Picker>
    </div>
  )
}

/** O volume ao longo da fala, com o agora à direita; em silêncio, uma linha de pontos. */
function Waveform({ levels }: { levels: RefObject<number[]> | Voice['levels'] }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    let frame = 0
    const draw = () => {
      frame = requestAnimationFrame(draw)
      const { clientWidth: width, clientHeight: height } = canvas
      const scale = devicePixelRatio
      canvas.width = Math.round(width * scale)
      canvas.height = Math.round(height * scale)
      const context = canvas.getContext('2d')
      if (!context) return
      context.scale(scale, scale)
      context.fillStyle = getComputedStyle(canvas).color
      const heard = levels.current ?? []
      const bars = Math.floor(width / (BAR + GAP))
      for (let index = 0; index < bars; index++) {
        const level = heard[heard.length - bars + index]
        const tall = Math.max(BAR, (level ?? 0) * height)
        context.globalAlpha = level === undefined ? 0.3 : 1
        context.beginPath()
        context.roundRect(index * (BAR + GAP), (height - tall) / 2, BAR, tall, BAR / 2)
        context.fill()
      }
    }
    draw()
    return () => cancelAnimationFrame(frame)
  }, [levels])
  return <canvas ref={ref} className="voice-wave" aria-hidden />
}
