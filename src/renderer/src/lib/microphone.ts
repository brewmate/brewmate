import { t } from '../../../shared/i18n'

const RATE = 16_000

export type Microphone = { id: string; label: string }

const real = (devices: MediaDeviceInfo[]): MediaDeviceInfo[] =>
  devices.filter(({ kind, deviceId }) => kind === 'audioinput' && deviceId !== 'default' && deviceId !== 'communications')

export async function listMicrophones(): Promise<Microphone[]> {
  return real(await navigator.mediaDevices.enumerateDevices()).map(({ deviceId, label }) => ({ id: deviceId, label }))
}

/** O nome do aparelho; o padrão do sistema vira o microfone que ele é agora. */
async function nameOf(track: MediaStreamTrack): Promise<string> {
  const { deviceId, groupId } = track.getSettings()
  if (deviceId !== 'default') return track.label
  const devices = await navigator.mediaDevices.enumerateDevices()
  return real(devices).find((device) => device.groupId === groupId)?.label ?? track.label
}

export type Capture = { label: string; stop: () => void }

/** Ouve um microfone, ou o padrão do sistema, e entrega o áudio em pedaços de 50 ms. */
export async function capture(id: string | undefined, onChunk: (chunk: ArrayBuffer) => void, onLost: () => void): Promise<Capture> {
  const open = (deviceId: ConstrainDOMString) =>
    navigator.mediaDevices.getUserMedia({ audio: { deviceId, channelCount: 1 } })
  let stream: MediaStream
  try {
    stream = await (id
      ? open({ exact: id }).catch((error) => {
          // Um microfone lembrado pode não estar mais ligado: aí vale o padrão.
          if (error instanceof DOMException && error.name === 'OverconstrainedError') return open('default')
          throw error
        })
      : open('default'))
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') throw new Error(t('No microphone was found.'))
    throw error
  }
  const context = new AudioContext({ sampleRate: RATE })
  const stop = () => {
    stream.getTracks().forEach((track) => track.stop())
    void context.close()
  }
  try {
    const track = stream.getAudioTracks()[0]!
    track.onended = onLost
    await context.audioWorklet.addModule('./voice-worklet.js')
    const recorder = new AudioWorkletNode(context, 'recorder', { channelCount: 1, channelCountMode: 'explicit' })
    recorder.port.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => onChunk(data)
    // Ligado à saída só para o navegador processar; o que sai dali é silêncio.
    context.createMediaStreamSource(stream).connect(recorder).connect(context.destination)
    return { label: await nameOf(track), stop }
  } catch (error) {
    stop()
    throw error
  }
}

/** O volume de um pedaço, de 0 a 1, na escala do ouvido. */
export function levelOf(chunk: ArrayBuffer): number {
  const samples = new Int16Array(chunk)
  let sum = 0
  for (const sample of samples) sum += (sample / 32768) ** 2
  const decibels = 10 * Math.log10(sum / samples.length + 1e-10)
  return Math.max(0, Math.min(1, (decibels + 55) / 45))
}
