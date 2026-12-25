// Junta o áudio do microfone em pedaços de 50 ms, no formato que o transcritor lê.
const CHUNK = 800

class Recorder extends AudioWorkletProcessor {
  samples = new Int16Array(CHUNK)
  size = 0

  process([input]) {
    for (const value of input[0] ?? []) {
      this.samples[this.size++] = Math.max(-1, Math.min(1, value)) * 32767
      if (this.size < CHUNK) continue
      this.port.postMessage(this.samples.buffer, [this.samples.buffer])
      this.samples = new Int16Array(CHUNK)
      this.size = 0
    }
    return true
  }
}

registerProcessor('recorder', Recorder)
