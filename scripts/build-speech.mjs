// Compila o transcritor do ditado. Sem ele o app funciona igual, e o microfone usa o Ditado do macOS.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const source = fileURLToPath(new URL('../native/speech.swift', import.meta.url))
const folder = fileURLToPath(new URL('../out/native/', import.meta.url))
const output = `${folder}speech`

const fresh = () => existsSync(output) && statSync(output).mtimeMs > statSync(source).mtimeMs

if (process.platform === 'darwin' && !fresh()) {
  try {
    // Sem as ferramentas da Apple, chamar o `xcrun` abriria uma janela pedindo para instalá-las.
    execFileSync('xcode-select', ['-p'], { stdio: 'ignore' })
    mkdirSync(folder, { recursive: true })
    const target = `${process.arch === 'arm64' ? 'arm64' : 'x86_64'}-apple-macosx13.0`
    execFileSync('xcrun', ['swiftc', '-O', '-parse-as-library', '-target', target, source, '-o', output], { stdio: 'pipe' })
  } catch (error) {
    console.warn('Dictation will use the macOS one: could not compile native/speech.swift (it needs Xcode 26 or later).')
    if (error.stderr?.length) console.warn(String(error.stderr).split('\n').slice(0, 5).join('\n'))
  }
}
