// Abre o app de verdade com dados só do teste e o agente de mentira, e mexe nele pela tela.
// The window stays hidden; `HEADED=1` shows it.
// `APP=<caminho do Brewmate.app>` testa o app empacotado; sem isso, o que está em `out/`.
import { execFileSync, spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const fake = join(root, 'tests/fake-agent.mjs')
// Os computadores da CI são bem mais lentos.
const TIMEOUT_MS = process.env.CI ? 60_000 : 20_000
/** Tela e saída do app quando um teste falha. */
const results = join(root, 'test-results')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Espera um valor verdadeiro; o erro conta o que se esperava. */
export async function until(what, check, timeout = TIMEOUT_MS) {
  const limit = Date.now() + timeout
  for (;;) {
    const value = await check()
    if (value) return value
    if (Date.now() > limit) throw new Error(`Timed out waiting for ${what}`)
    await sleep(50)
  }
}

/** Uma pasta só do teste, com um projeto Git e os dados do app. Apagada no fim. */
export function sandbox(t) {
  // O macOS devolve um atalho; o Git e o app usam o caminho de verdade.
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'brewmate-test-')))
  /** O que fechar antes de apagar a pasta. */
  const opened = []
  t.after(async () => {
    for (const close of opened) await close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })
  const project = join(dir, 'project')
  const data = join(dir, 'data')
  mkdirSync(project)
  mkdirSync(data)
  const git = (...args) => execFileSync('git', args, { cwd: project, encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.com')
  git('config', 'commit.gpgsign', 'false')
  writeFileSync(join(project, 'README.md'), 'Test\n')
  git('add', '.')
  git('commit', '-qm', 'Start')
  const agents = Object.fromEntries(['claude', 'codex', 'grok', 'devin'].map((engine) => [engine, { command: fake }]))
  // A hidden window never has focus, so every thread would notify.
  const settings = { language: 'en', agents, notifications: false }
  writeFileSync(join(data, 'settings.json'), JSON.stringify(settings))
  writeFileSync(join(data, 'projects.json'), JSON.stringify([project]))
  const received = () => {
    const file = join(dir, 'agent/received.jsonl')
    return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []
  }
  return { dir, project, data, settings, git, received, opened }
}

/** Copia dados salvos por uma versão antiga, apontados para o projeto do teste. */
export function useSavedData({ data, project, settings }, name) {
  cpSync(join(root, 'tests/fixtures', name), data, { recursive: true })
  const conversations = join(data, 'conversations')
  for (const file of readdirSync(conversations)) {
    const path = join(conversations, file)
    writeFileSync(path, readFileSync(path, 'utf8').replaceAll('/PROJECT', project))
  }
  const saved = JSON.parse(readFileSync(join(data, 'settings.json'), 'utf8'))
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ ...saved, agents: settings.agents, notifications: settings.notifications }))
}

export async function openApp(t, { dir, data, opened }) {
  const packaged = process.env.APP
  const command = packaged ? join(packaged, 'Contents/MacOS/Brewmate') : createRequire(import.meta.url)('electron')
  const portFile = join(data, 'DevToolsActivePort')
  rmSync(portFile, { force: true })
  const { ELECTRON_RUN_AS_NODE: _, ...inherited } = process.env
  const env = {
    ...inherited,
    // O agente de mentira é um script do Node.
    PATH: [dirname(process.execPath), process.env.PATH].join(delimiter),
    FAKE_AGENT_DIR: join(dir, 'agent')
  }
  const args = [...(packaged ? [] : [root]), `--user-data-dir=${data}`, '--remote-debugging-port=0', '--use-mock-keychain']
  if (!process.env.HEADED) args.push('--hidden-window')
  const child = spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
  let log = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (log = (log + chunk).slice(-4000)))
  const exited = new Promise((resolve) => child.on('close', resolve))
  let capture = async () => {}
  const close = async () => {
    if (child.exitCode === null && child.signalCode === null && !t.passed) await capture().catch(() => {})
    // Como a pessoa fecha: o app grava o que falta antes de sair.
    child.kill('SIGTERM')
    const forced = setTimeout(() => child.kill('SIGKILL'), 5000)
    await exited
    clearTimeout(forced)
  }
  opened.push(close)

  let page
  try {
    page = await until('the window', async () => {
      if (child.exitCode !== null) throw new Error(`The app exited with code ${child.exitCode}`)
      if (!existsSync(portFile)) return
      const [port] = readFileSync(portFile, 'utf8').split('\n')
      const pages = await fetch(`http://127.0.0.1:${port}/json`).then((response) => response.json(), () => [])
      return pages.find(({ type }) => type === 'page')
    })
  } catch (error) {
    throw new Error(`${error.message}\n${log}`)
  }
  const socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.onopen = resolve
    socket.onerror = reject
  })
  const calls = new Map()
  let lastId = 0
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data)
    if (error) calls.get(id)?.reject(new Error(error.message))
    else calls.get(id)?.resolve(result)
    calls.delete(id)
  }
  socket.onclose = () => calls.forEach(({ reject }) => reject(new Error(`The window closed\n${log}`)))
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      calls.set(++lastId, { resolve, reject })
      socket.send(JSON.stringify({ id: lastId, method, params }))
    })
  capture = async () => {
    mkdirSync(results, { recursive: true })
    const file = join(results, t.name.replace(/[^\w]+/g, '-'))
    writeFileSync(`${file}.log`, log)
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(`${file}.png`, Buffer.from(data, 'base64'))
  }
  /** Roda `fn` na tela do app; os argumentos vão como JSON. */
  const run = async (fn, ...args) => {
    const expression = `(${fn})(...${JSON.stringify(args)})`
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }
  const app = {
    run,
    close,
    /** Clica no botão visível com este nome. */
    click: (name) =>
      until(`the button "${name}"`, () =>
        run((name) => {
          const buttons = [...document.querySelectorAll('button, [role="menuitem"], [role="menuitemradio"]')]
          const found = buttons.find((button) => button.checkVisibility() && !button.disabled && [button.innerText.trim(), button.ariaLabel, button.title].includes(name))
          found?.click()
          return Boolean(found)
        }, name)
      ),
    /** Escreve na caixa de mensagem e envia com Enter. */
    async say(text) {
      await until('the message box', () =>
        run(() => {
          document.querySelector('.composer textarea')?.focus()
          return document.activeElement?.matches('.composer textarea')
        })
      )
      await send('Input.insertText', { text })
      const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }
      await send('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...key })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...key })
    },
    timeline: () => run(() => document.querySelector('.timeline')?.innerText ?? ''),
    async sees(text) {
      try {
        await until(`"${text}" in the thread`, async () => (await app.timeline()).includes(text))
      } catch (error) {
        throw new Error(`${error.message}\n--- on screen ---\n${await run(() => document.body.innerText)}`)
      }
    },
    threads: () => run(() => window.ade.getState().then(({ conversations }) => conversations)),
    /** Espera a thread parar e a devolve. */
    idle: (id) => until('the thread to stop', async () => (await app.threads()).find((thread) => (!id || thread.id === id) && thread.status === 'idle')),
    async openThread(title) {
      await until(`the thread "${title}" in the sidebar`, () =>
        run((title) => {
          const row = [...document.querySelectorAll('.row-main')].find((row) => row.innerText.includes(title))
          row?.click()
          return Boolean(row)
        }, title)
      )
    }
  }
  await until('the interface', () => run(() => Boolean(window.ade && document.querySelector('.composer textarea, .row-main'))))
  return app
}
