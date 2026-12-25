// Transcreve no próprio Mac o áudio que chega pela entrada padrão.
//
//   speech locales        os idiomas que o macOS transcreve, em JSON
//   speech <idioma>       lê PCM de 16 bits, mono, 16 kHz, e escreve uma linha de JSON por novidade
//
// Quem ouve o microfone é a tela do Brewmate, então este processo não precisa de permissão nenhuma.
import AVFoundation
import Foundation
import Speech

func emit(_ message: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: message) else { return }
  FileHandle.standardOutput.write(data + Data([10]))
}

struct Failure: Error { let code: String }

@available(macOS 26.0, *)
func transcribe(_ tag: String) async throws {
  guard let locale = await SpeechTranscriber.supportedLocale(equivalentTo: Locale(identifier: tag)) else {
    throw Failure(code: "locale")
  }
  let transcriber = SpeechTranscriber(
    locale: locale, transcriptionOptions: [], reportingOptions: [.volatileResults, .fastResults], attributeOptions: [])

  // O modelo do idioma é do sistema: baixado uma vez, serve a todos os apps.
  if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
    emit(["type": "download", "progress": 0])
    let watch = request.progress.observe(\.fractionCompleted) { progress, _ in
      emit(["type": "download", "progress": progress.fractionCompleted])
    }
    defer { watch.invalidate() }
    do { try await request.downloadAndInstall() } catch { throw Failure(code: "download") }
  }

  let input = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16_000, channels: 1, interleaved: true)!
  let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber], considering: input) ?? input
  let converter = format == input ? nil : AVAudioConverter(from: input, to: format)
  let analyzer = SpeechAnalyzer(modules: [transcriber])
  let (stream, feed) = AsyncStream<AnalyzerInput>.makeStream()

  let results = Task {
    for try await result in transcriber.results {
      emit(["type": result.isFinal ? "final" : "partial", "text": String(result.text.characters)])
    }
  }
  try await analyzer.start(inputSequence: stream)
  emit(["type": "ready"])

  // A leitura bloqueia, então fica fora das tarefas assíncronas.
  Thread.detachNewThread {
    var rest = Data()
    while true {
      let chunk = FileHandle.standardInput.availableData
      if chunk.isEmpty { break }
      rest.append(chunk)
      let frames = rest.count / 2
      guard frames > 0, let buffer = AVAudioPCMBuffer(pcmFormat: input, frameCapacity: AVAudioFrameCount(frames)) else { continue }
      buffer.frameLength = AVAudioFrameCount(frames)
      rest.withUnsafeBytes { _ = memcpy(buffer.int16ChannelData![0], $0.baseAddress!, frames * 2) }
      rest = Data(rest.dropFirst(frames * 2))
      guard let converter else {
        feed.yield(AnalyzerInput(buffer: buffer))
        continue
      }
      let capacity = AVAudioFrameCount((Double(frames) * format.sampleRate / input.sampleRate).rounded(.up)) + 32
      guard let converted = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: capacity) else { continue }
      var used = false
      converter.convert(to: converted, error: nil) { _, status in
        status.pointee = used ? .noDataNow : .haveData
        defer { used = true }
        return used ? nil : buffer
      }
      if converted.frameLength > 0 { feed.yield(AnalyzerInput(buffer: converted)) }
    }
    feed.finish()
  }

  // Termina quando a entrada fecha, já com a última frase.
  try await analyzer.finalizeAndFinishThroughEndOfInput()
  try await results.value
}

@main
struct Main {
  static func main() async {
    guard #available(macOS 26.0, *), SpeechTranscriber.isAvailable else {
      emit(["type": "error", "code": "unsupported"])
      exit(1)
    }
    let argument = CommandLine.arguments.dropFirst().first ?? "locales"
    if argument == "locales" {
      emit(["type": "locales", "locales": await SpeechTranscriber.supportedLocales.map { $0.identifier(.bcp47) }.sorted()])
      return
    }
    do {
      try await transcribe(argument)
    } catch {
      emit(["type": "error", "code": (error as? Failure)?.code ?? "failed", "detail": "\(error)"])
      exit(1)
    }
  }
}
