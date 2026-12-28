import { useCallback, useEffect, useRef, useState } from 'react'
import { capture, levelOf, listMicrophones, type Capture, type Microphone } from '../lib/microphone'
import { errorMessage } from '../lib/format'

/** O microfone e o idioma que a pessoa escolheu, lembrados entre uma abertura e outra. */
const MICROPHONE_KEY = 'voz-microfone'
const LOCALE_KEY = 'voz-idioma'
/** Volumes guardados: mais do que cabe na faixa mais larga. */
const MAX_LEVELS = 1000
const CHUNKS_PER_SECOND = 20

export type Voice = {
  phase: 'off' | 'starting' | 'download' | 'listening' | 'finishing'
  /** Quanto do idioma já foi baixado, de 0 a 1. */
  progress: number
  /** O nome do microfone que está ouvindo. */
  label: string
  microphones: Microphone[]
  /** O escolhido pela pessoa; ausente, vale o padrão do sistema. */
  microphone?: string
  locales: string[]
  locale: string
  seconds: number
  /** O volume de cada pedaço, do mais antigo ao mais novo. */
  levels: { readonly current: number[] }
  start: () => void
  finish: () => void
  cancel: () => void
  chooseMicrophone: (id: string | undefined) => void
  chooseLocale: (locale: string) => void
}

type Handlers = {
  onStart: () => void
  /** Tudo o que foi dito até aqui. */
  onText: (text: string) => void
  onEnd: (error?: string) => void
  onCancel: () => void
}

/** Quem está ditando: com a tela dividida há duas caixas, e o transcritor avisa todas. */
let speaker: (() => void) | undefined

export function useVoice(handlers: Handlers): Voice {
  const [phase, setPhase] = useState<Voice['phase']>('off')
  const [progress, setProgress] = useState(0)
  const [label, setLabel] = useState('')
  const [microphones, setMicrophones] = useState<Microphone[]>([])
  const [microphone, setMicrophone] = useState(() => localStorage.getItem(MICROPHONE_KEY) ?? undefined)
  const [locales, setLocales] = useState<string[]>([])
  const [locale, setLocale] = useState('')
  const [seconds, setSeconds] = useState(0)
  const levels = useRef<number[]>([])
  const latest = useRef(handlers)
  latest.current = handlers
  /** Muda a cada começo e fim: o que uma fala anterior ainda esperava não vale mais. */
  const session = useRef(0)
  const live = useRef({ audio: undefined as Capture | undefined, final: '', partial: '', chunks: 0, ready: false, sending: false, switching: false })

  /** Só diz que ouve com o transcritor e o microfone prontos: antes disso, a fala se perderia. */
  const heard = useCallback(() => {
    const { ready, audio } = live.current
    if (ready && audio) setPhase((phase) => (phase === 'finishing' ? phase : 'listening'))
  }, [])

  const release = useCallback(() => {
    session.current++
    live.current.audio?.stop()
    live.current.audio = undefined
    setPhase('off')
  }, [])
  const end = useCallback((error?: string) => {
    release()
    latest.current.onEnd(error)
  }, [release])
  const fail = (cause: unknown) => {
    window.ade.cancelVoice()
    end(errorMessage(cause))
  }

  const listen = async (id: string | undefined, current: number) => {
    const audio = await capture(
      id,
      (chunk) => {
        const state = live.current
        if (session.current !== current || !state.sending) return
        levels.current = [...levels.current.slice(1 - MAX_LEVELS), levelOf(chunk)]
        setSeconds(Math.floor(++state.chunks / CHUNKS_PER_SECOND))
        window.ade.sendVoice(chunk)
      },
      // Desligado no meio da fala: o que já foi dito fica.
      () => session.current === current && finish()
    )
    if (session.current !== current) return audio.stop()
    live.current.audio?.stop()
    live.current.audio = audio
    setLabel(audio.label)
    heard()
    // Os nomes só aparecem depois da permissão.
    setMicrophones(await listMicrophones())
  }

  const start = async () => {
    if (phase !== 'off') return
    // A outra caixa para, com o texto que já tinha.
    if (speaker !== release) speaker?.()
    speaker = release
    const current = ++session.current
    live.current = { audio: undefined, final: '', partial: '', chunks: 0, ready: false, sending: true, switching: false }
    levels.current = []
    setSeconds(0)
    setLabel('')
    try {
      const { locales, preferred } = await window.ade.voiceLocales()
      // Sem o transcritor, o do sistema, com a janela dele.
      if (locales.length === 0) return window.ade.dictate()
      const saved = localStorage.getItem(LOCALE_KEY)
      const chosen = saved && locales.includes(saved) ? saved : preferred
      setLocales(locales)
      setLocale(chosen)
      setPhase('starting')
      latest.current.onStart()
      await window.ade.startVoice(chosen)
      if (session.current !== current) return
      await listen(microphone, current)
    } catch (error) {
      if (session.current === current) fail(error)
    }
  }

  const finish = () => {
    live.current.audio?.stop()
    live.current.audio = undefined
    live.current.sending = false
    setPhase('finishing')
    window.ade.finishVoice()
  }

  const cancel = () => {
    window.ade.cancelVoice()
    release()
    latest.current.onCancel()
  }

  const chooseMicrophone = (id: string | undefined) => {
    setMicrophone(id)
    if (id) localStorage.setItem(MICROPHONE_KEY, id)
    else localStorage.removeItem(MICROPHONE_KEY)
    const current = session.current
    listen(id, current).catch((error) => session.current === current && fail(error))
  }

  const chooseLocale = async (next: string) => {
    setLocale(next)
    localStorage.setItem(LOCALE_KEY, next)
    const state = live.current
    const current = session.current
    // O que já foi dito fica como está; o idioma novo vale daqui em diante.
    const said = (state.final + state.partial).trimEnd()
    state.final = said && `${said} `
    state.partial = ''
    state.switching = true
    state.ready = false
    setPhase('starting')
    try {
      await window.ade.startVoice(next)
      state.switching = false
      state.sending = true
    } catch (error) {
      if (session.current === current) fail(error)
    }
  }

  useEffect(
    () =>
      window.ade.onVoice((event) => {
        if (speaker !== release) return
        const state = live.current
        // Ainda do idioma anterior.
        if (state.switching) return
        if (event.type === 'download') {
          // O que for dito durante o download não teria quem ouvisse.
          state.sending = false
          setProgress(event.progress)
          setPhase('download')
        } else if (event.type === 'ready') {
          state.sending = true
          state.ready = true
          heard()
        } else if (event.type === 'end') end(event.error)
        else {
          if (event.type === 'final') state.final += event.text
          state.partial = event.type === 'final' ? '' : event.text
          latest.current.onText((state.final + state.partial).trim())
        }
      }),
    [end, heard, release]
  )

  // Um microfone ligado ou desligado durante a fala.
  const on = phase !== 'off'
  useEffect(() => {
    if (!on) return
    const changed = () => void listMicrophones().then(setMicrophones)
    navigator.mediaDevices.addEventListener('devicechange', changed)
    return () => navigator.mediaDevices.removeEventListener('devicechange', changed)
  }, [on])

  // Sair da tela solta o microfone.
  const active = useRef(on)
  active.current = on
  useEffect(
    () => () => {
      if (!active.current) return
      window.ade.cancelVoice()
      release()
    },
    [release]
  )

  return {
    phase, progress, label, microphones, microphone, locales, locale, seconds, levels,
    start: () => void start(), finish, cancel, chooseMicrophone, chooseLocale: (next) => void chooseLocale(next)
  }
}
