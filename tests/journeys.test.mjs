// Os caminhos que não podem quebrar, no app de verdade. Ver `docs/internals/testing.md`.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'node:test'
import { openApp, sandbox, until, useSavedData } from './app.mjs'

const AGENTS = [
  { provider: 'claude', name: 'Claude Code' },
  { provider: 'codex', name: 'Codex' },
  { provider: 'grok', name: 'Grok' },
  { provider: 'devin', name: 'Devin' }
]

/** Escolhe o agente no menu que mostra `from`. */
async function pick(app, from, to) {
  if (from === to) return
  await app.click(`Agent: ${from}`)
  await app.click(to)
  await until(`${to} to be chosen`, () => app.run((label) => [...document.querySelectorAll('button')].some((button) => button.ariaLabel === label), `Agent: ${to}`))
}

/** Arrasta o cartão da tela, como a pessoa faria, e devolve se a coluna o aceitou. */
const drag = (app, column) =>
  app.run(async (column) => {
    const dataTransfer = new DataTransfer()
    const fire = (target, type) => target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }))
    const frame = () => new Promise((resolve) => setTimeout(resolve, 100))
    const card = document.querySelector('.board .card')
    fire(card, 'dragstart')
    await frame()
    const cell = document.querySelector(`.board ul[aria-label$="${column}"]`).parentElement
    const accepted = !fire(cell, 'dragover')
    if (accepted) fire(cell, 'drop')
    fire(card, 'dragend')
    await frame()
    return accepted
  }, column)
const cardIn = (app, column) =>
  until(`the card in ${column}`, () => app.run((column) => Boolean(document.querySelector(`.board ul[aria-label$="${column}"] .card`)), column))

// Cada caminho abre o próprio app, com os próprios dados; três por vez cabem numa máquina comum.
describe('journeys', { concurrency: 3 }, () => {
  for (const { provider, name } of AGENTS) {
    test(`${name}: sends, receives and shows errors`, async (t) => {
      const box = sandbox(t)
      const app = await openApp(t, box)
      await pick(app, 'Claude Code', name)
      await app.say('Hello')
      await app.sees(`${provider} #1: Hello`)
      const { id, provider: used } = await app.idle()
      assert.equal(used, provider)

      await app.say('fail')
      await app.sees('fake failure')
      await app.idle(id)
      // Depois de o processo cair, a próxima mensagem retoma a mesma sessão.
      await app.say('crash')
      await app.sees('fake agent crashed')
      await app.idle(id)
      await app.say('Still there?')
      await app.sees(`${provider} #4: Still there?`)
    })

    test(`${name}: runs a command only after approval`, async (t) => {
      const box = sandbox(t)
      const app = await openApp(t, box)
      await pick(app, 'Claude Code', name)
      await app.say('run: touch denied.txt')
      await app.click('Deny')
      await app.sees('Command declined')
      const { id } = await app.idle()
      await app.say('run: touch allowed.txt')
      await app.click('Allow')
      await app.sees('Command finished')
      await app.idle(id)
      const { path } = (await app.threads())[0].worktree
      assert.equal(existsSync(join(path, 'denied.txt')), false)
      assert.equal(existsSync(join(path, 'allowed.txt')), true)
      // A pasta do projeto fica como estava.
      assert.equal(box.git('status', '--porcelain'), '')
    })

    test(`${name}: stops, and resumes after the app is closed`, async (t) => {
      const box = sandbox(t)
      const first = await openApp(t, box)
      await pick(first, 'Claude Code', name)
      await first.say('wait')
      await first.sees('Working on it')
      await first.click('Stop')
      await first.sees('Interrupted by you.')
      await first.idle()
      await first.say('Before closing')
      await first.sees(`${provider} #2: Before closing`)
      await first.close()

      const second = await openApp(t, box)
      await second.openThread('wait')
      await second.sees('Before closing')
      await second.say('After opening')
      await second.sees(`${provider} #3: After opening`)
      assert.doesNotMatch(await second.timeline(), /Repeated history/)
      const sessions = new Set(box.received().map(({ session }) => session))
      assert.equal(sessions.size, 1)
    })
  }

  test('switches the agent of a thread and hands over the history', async (t) => {
    const box = sandbox(t)
    const app = await openApp(t, box)
    await app.say('The word is pineapple')
    await app.sees('claude #1: The word is pineapple')
    await app.idle()
    await pick(app, 'Claude Code', 'Codex')
    await app.say('What was the word?')
    await app.sees('codex #1: What was the word?')
    await app.idle()
    const handed = box.received().at(-1)
    assert.equal(handed.agent, 'codex')
    assert.match(handed.text, /pineapple/)

    // O primeiro retoma a sessão dele e recebe só o que perdeu.
    await pick(app, 'Codex', 'Claude Code')
    await app.say('And now?')
    await app.sees('claude #2: And now?')
    const back = box.received().at(-1)
    assert.match(back.text, /What was the word\?/)
    assert.doesNotMatch(back.text, /pineapple/)
  })

  test('removes a worktree without losing work', async (t) => {
    const box = sandbox(t)
    const app = await openApp(t, box)
    await app.say('run: echo kept > kept.txt && git add kept.txt && git commit -qm Kept && echo draft > draft.txt')
    await app.click('Allow')
    await app.sees('Command finished')
    const { id } = await app.idle()
    const { worktree } = (await app.threads())[0]
    await app.run((id) => window.ade.setArchived(id, true), id)

    // Cancelar não apaga nada.
    await app.click('Remove worktree')
    await until('the question', () => app.run(() => document.querySelector('dialog.question')?.innerText.includes('draft.txt')))
    await app.click('Cancel')
    await until('the question to close', () => app.run(() => !document.querySelector('dialog.question')))
    assert.equal(readFileSync(join(worktree.path, 'draft.txt'), 'utf8'), 'draft\n')

    await app.click('Remove worktree')
    await until('the question', () => app.run(() => Boolean(document.querySelector('dialog.question'))))
    await app.run(() => document.querySelector('dialog.question button.danger').click())
    await until('the folder to go away', () => !existsSync(worktree.path))
    // O commit continua na branch dele, e o projeto não muda.
    assert.equal(box.git('show', `${worktree.branch}:kept.txt`), 'kept')
    assert.equal(box.git('status', '--porcelain'), '')
  })

  test('keeps the tasks of a board until their thread exists', async (t) => {
    const box = sandbox(t)
    const saved = () => JSON.parse(readFileSync(join(box.data, 'tasks.json'), 'utf8')).map(({ text }) => text)
    const first = await openApp(t, box)
    await first.run(async (cwd) => {
      await window.ade.saveTask({ cwd, text: 'First task\nWith details' })
      await window.ade.saveTask({ cwd, text: 'Second task', label: 'bug' })
    }, box.project)
    await first.close()

    const app = await openApp(t, box)
    await app.click('Board')
    // Sem conseguir criar a thread, a tarefa continua no quadro.
    renameSync(box.project, `${box.project}-away`)
    await app.click('Start: First task')
    await until('the error', () => app.run(() => Boolean(document.querySelector('dialog.question'))))
    assert.deepEqual(saved(), ['First task\nWith details', 'Second task'])
    renameSync(`${box.project}-away`, box.project)
    await app.run(() => document.querySelector('dialog.question button').click())

    // Dois cliques seguidos abrem uma thread só.
    await app.run(async () => {
      const [{ id }] = (await window.ade.getState()).tasks
      await Promise.allSettled([window.ade.startTask(id), window.ade.startTask(id)])
    })
    const thread = await app.idle()
    assert.equal((await app.threads()).length, 1)
    assert.ok(thread.worktree)
    assert.match(box.received()[0].text, /With details/)
    assert.deepEqual(saved(), ['Second task'])
  })

  test('a thread dropped in a column calls its bot, and only on the way forward', async (t) => {
    const box = sandbox(t)
    const first = await openApp(t, box)
    await first.say('Write the panel')
    const { id } = await first.idle()
    await first.run(async (cwd) => {
      const bot = (name) => ({ name, role: 'Checks the work', provider: 'claude', model: 'opus', mode: 'ask', schedules: [] })
      const zeca = await window.ade.saveBot(bot('Zeca'))
      const ana = await window.ade.saveBot(bot('Ana'))
      await window.ade.saveColumn({ cwd, name: 'Tests', botId: ana, mission: 'Run the tests' })
      // Sem uma coluna antes dela, fica na frente da outra.
      await window.ade.saveColumn({ cwd, name: 'Security', botId: zeca, mission: 'Look for flaws', after: '' })
    }, box.project)
    const free = (app) => until('the bot to answer', async () => (await app.threads()).every(({ status, asking }) => status === 'idle' && !asking))
    const asked = () => box.received().map(({ text }) => text.split('\n')[0])

    await first.click('Board')
    await cardIn(first, 'To review')
    assert.equal(await drag(first, 'Security'), true)
    await cardIn(first, 'Security')
    await until('the mission to arrive', () => asked().length === 2)
    await free(first)
    assert.deepEqual(asked(), ['Write the panel', 'Look for flaws'])
    assert.match(box.received()[1].text, /Write the panel/)
    // Só a pessoa tira o cartão de lá.
    await cardIn(first, 'Security')
    await first.close()

    // Uma coluna de um bot que já não existe.
    const file = join(box.data, 'columns.json')
    writeFileSync(file, JSON.stringify([...JSON.parse(readFileSync(file, 'utf8')), { id: 'gone', cwd: box.project, name: 'Gone', botId: 'gone', mission: 'Nothing' }]))
    const app = await openApp(t, box)
    await app.click('Board')
    await cardIn(app, 'Security')
    // Sem o bot, o cartão fica onde estava.
    await drag(app, 'Gone')
    await until('the error', () => app.run(() => Boolean(document.querySelector('dialog.question'))))
    await app.run(() => document.querySelector('dialog.question button').click())
    await cardIn(app, 'Security')
    assert.equal(await drag(app, 'Working'), false)
    await drag(app, 'Tests')
    await until('the second mission', () => asked().length === 3)
    await free(app)
    await drag(app, 'Security')
    await cardIn(app, 'Security')
    await drag(app, 'To review')
    await cardIn(app, 'To review')
    assert.deepEqual(asked(), ['Write the panel', 'Look for flaws', 'Run the tests'])

    await app.openThread('Write the panel')
    await app.sees('Look for flaws')
    await app.sees('Run the tests')
    assert.equal((await app.threads()).find((thread) => thread.id === id).columnId, undefined)
  })

  test('a task dropped in a column starts with its bot', async (t) => {
    const box = sandbox(t)
    const app = await openApp(t, box)
    const bot = await app.run(async (cwd) => {
      const id = await window.ade.saveBot({ name: 'Zeca', role: 'Checks the work', provider: 'claude', model: 'opus', mode: 'ask', schedules: [] })
      await window.ade.saveColumn({ cwd, name: 'Security', botId: id, mission: 'Look for flaws' })
      await window.ade.saveTask({ cwd, text: 'Review the login', provider: 'codex' })
      return id
    }, box.project)
    await app.click('Board')
    await cardIn(app, 'To do')

    // Sem conseguir criar a thread, a tarefa continua no quadro.
    renameSync(box.project, `${box.project}-away`)
    await drag(app, 'Security')
    await until('the error', () => app.run(() => Boolean(document.querySelector('dialog.question'))))
    await app.run(() => document.querySelector('dialog.question button').click())
    await cardIn(app, 'To do')
    renameSync(`${box.project}-away`, box.project)

    assert.equal(await drag(app, 'Security'), true)
    await cardIn(app, 'Security')
    const thread = await app.idle()
    assert.equal(thread.botId, bot)
    assert.equal(thread.title, 'Review the login')
    // Uma chamada só, com a tarefa e a missão da coluna.
    assert.equal(box.received().length, 1)
    assert.match(box.received()[0].text, /Review the login\n\nLook for flaws/)
    assert.deepEqual(JSON.parse(readFileSync(join(box.data, 'tasks.json'), 'utf8')), [])
    await cardIn(app, 'Security')
  })

  test('each project has its own columns', async (t) => {
    const box = sandbox(t)
    const other = join(box.dir, 'other')
    mkdirSync(other)
    writeFileSync(join(box.data, 'projects.json'), JSON.stringify([box.project, other]))
    const app = await openApp(t, box)
    const { task, mine, theirs, ana } = await app.run(async ([cwd, other]) => {
      const bot = (name, cwd) => window.ade.saveBot({ name, cwd, role: 'Checks the work', provider: 'claude', model: 'opus', mode: 'ask', schedules: [] })
      const zeca = await bot('Zeca')
      const mine = await window.ade.saveColumn({ cwd, name: 'Security', botId: zeca, mission: 'Look for flaws' })
      const theirs = await window.ade.saveColumn({ cwd: other, name: 'Texts', botId: zeca, mission: 'Fix the texts' })
      return { task: await window.ade.saveTask({ cwd, text: 'Review the login' }), mine, theirs, ana: await bot('Ana', other) }
    }, [box.project, other])
    const fails = (code, arg) => app.run(`() => (${code})(${JSON.stringify(arg)}).then(() => undefined, (error) => error.message)`)

    await app.click('Board')
    const titles = () =>
      app.run(() => Object.fromEntries([...document.querySelectorAll('.lane')].map((lane) => [lane.ariaLabel, [...lane.querySelectorAll('h2 .truncate')].map(({ textContent }) => textContent)])))
    await until('both boards', async () => Object.keys(await titles()).length === 2)
    assert.deepEqual(await titles(), {
      project: ['To do', 'Working', 'To review', 'Security', 'Done'],
      other: ['To do', 'Working', 'To review', 'Texts', 'Done']
    })

    // Nem por fora da tela um cartão vai para a coluna de outro projeto, e a tarefa continua no quadro.
    assert.match(await fails('({ task, theirs }) => window.ade.startTask(task, theirs)', { task, theirs }), /another project/)
    assert.equal((await app.threads()).length, 0)
    assert.match(await fails('(input) => window.ade.saveColumn(input)', { cwd: box.project, name: 'Tests', botId: ana, mission: 'Run' }), /another project/)

    // Editar uma não mexe na do outro.
    await app.run(async (id) => {
      const { columns } = await window.ade.getState()
      await window.ade.saveColumn({ ...columns.find((column) => column.id === id), name: 'Safety', mission: 'Only the serious ones' })
    }, mine)
    await until('the new name', async () => (await titles()).project.includes('Safety'))
    assert.deepEqual((await titles()).other, ['To do', 'Working', 'To review', 'Texts', 'Done'])

    assert.equal(await drag(app, 'project: Safety'), true)
    await cardIn(app, 'project: Safety')
    const thread = await app.idle()
    assert.match(box.received()[0].text, /Only the serious ones/)
    assert.match(await fails('({ id, theirs }) => window.ade.moveThread(id, theirs)', { id: thread.id, theirs }), /another project/)
  })

  test('keeps a scheduled task, runs it on time and only once', async (t) => {
    const box = sandbox(t)
    const saved = () => JSON.parse(readFileSync(join(box.data, 'routines.json'), 'utf8'))
    const first = await openApp(t, box)
    await first.run(
      (cwd) => window.ade.saveRoutine({ prompt: 'Look at the news', every: 'hour', time: '00:00', day: 1, cwd, enabled: true, provider: 'claude', mode: 'ask' }),
      box.project
    )
    // Salva agora, ela só conta do próximo horário em diante.
    assert.equal((await first.threads()).length, 0)
    await first.close()

    // Como se o último horário tivesse acabado de passar.
    const time = `00:${String(new Date().getMinutes()).padStart(2, '0')}`
    writeFileSync(join(box.data, 'routines.json'), JSON.stringify(saved().map((routine) => ({ ...routine, time, since: Date.now() - 2 * 60 * 60 * 1000 }))))
    const app = await openApp(t, box)
    const { id } = await app.idle()
    await until('the last run to be saved', () => saved()[0].lastId === id)
    await app.close()

    const again = await openApp(t, box)
    await again.click('Scheduled')
    await again.click('Open the last run')
    await again.sees('claude #1: Look at the news')
    assert.equal((await again.threads()).length, 1)
  })

  test('opens data saved by an old version', async (t) => {
    const box = sandbox(t)
    useSavedData(box, 'first-version')
    const broken = join(box.data, 'conversations/broken.json')
    const before = readFileSync(broken, 'utf8')
    const app = await openApp(t, box)
    await app.openThread('Saved long ago')
    await app.sees('An answer from the first version')
    assert.equal((await app.threads()).length, 1)
    // Um arquivo ilegível não impede o resto de abrir e não é apagado.
    assert.equal(readFileSync(broken, 'utf8'), before)
  })

  test('a plan and the Markdown of the thread open at the side', async (t) => {
    const box = sandbox(t)
    const app = await openApp(t, box)
    const panel = () => app.run(() => document.querySelector('.documents')?.innerText ?? '')
    const shows = (text) => until(`the panel to show "${text}"`, async () => (await panel()).includes(text))
    await app.say('plan')
    // Abre sozinho, com o texto inteiro.
    await shows('Run the tests')
    await app.click('Follow the plan')
    await app.sees('Following the plan.')
    const { id } = await app.idle()
    // O plano continua lá, e o arquivo citado na conversa abre no mesmo lugar.
    await shows('Run the tests')
    await app.click('NOTES.md')
    await shows('Written by the fake agent.')
    const read = (path) => app.run((id, path) => window.ade.readDocument(id, path).then(() => 'read', () => 'refused'), id, path)
    assert.equal(await read('NOTES.md'), 'read')
    assert.equal(await read('../../outside.md'), 'refused')
    assert.equal(await read('/etc/hosts'), 'refused')
  })

  test('finds a file of the folder and shows its code', async (t) => {
    const box = sandbox(t)
    writeFileSync(join(box.dir, 'secret.txt'), 'outside')
    mkdirSync(join(box.project, 'src/deep'), { recursive: true })
    const lines = (count, last) => Array.from({ length: count }, (_, index) => `const value${index + 1} = ${index + 1}`).concat(last, '').join('\n')
    writeFileSync(join(box.project, 'src/deep/app.ts'), lines(400, '// committed'))
    writeFileSync(join(box.project, 'image.png'), Buffer.from([0x89, 0x50, 0, 1]))
    symlinkSync(join(box.dir, 'secret.txt'), join(box.project, 'link.txt'))
    box.git('add', '.')
    box.git('commit', '-qm', 'Files')
    const app = await openApp(t, box)
    const panel = () => app.run(() => document.querySelector('.documents')?.innerText ?? '')
    const shows = (text) => until(`the panel to show "${text}"`, async () => (await panel()).includes(text))
    const line = (number) =>
      app.run((number) => {
        const line = document.querySelector(`[data-line="${number}"]`)
        const body = document.querySelector('.documents-body')
        if (!line || !body) return
        const { top, bottom } = line.getBoundingClientRect()
        const frame = body.getBoundingClientRect()
        // `innerText` is empty in the lines that the browser skips.
        return { text: line.textContent, marked: line.className === 'marked', visible: top >= frame.top && bottom <= frame.bottom, scroll: body.scrollTop }
      }, number)

    await app.say('See `src/deep/app.ts:300`')
    await app.sees('claude #1')
    const { id, worktree } = await app.idle()
    // Nothing was written in this thread: the panel opens in the list, and the folders open one by one.
    await app.click('Files')
    await shows('image.png')
    assert.doesNotMatch(await panel(), /app\.ts/)
    const search = (text) =>
      app.run((text) => {
        const input = document.querySelector('.file-picker input')
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, text)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }, text)
    await search('app.ts')
    await shows('src/deep')
    await app.run(() => document.querySelector('.file-entry').click())
    await shows('const value1 = 1')
    await until('the colors', () => app.run(() => Boolean(document.querySelector('.code-lines span[style*="keyword"]'))))

    // A path in an answer goes to its line, and an edit of the agent keeps the place.
    await app.run(() => [...document.querySelectorAll('.timeline .document-link')].at(-1).click())
    await until('line 300', async () => (await line(300))?.visible && (await line(300)).marked)
    const { scroll } = await line(300)
    writeFileSync(join(worktree.path, 'src/deep/app.ts'), lines(400, '// changed in the worktree'))
    await app.say('Again')
    await app.sees('claude #2')
    await until('the new text', async () => (await line(401))?.text === '// changed in the worktree')
    assert.equal((await line(300)).scroll, scroll)

    const read = (path) => app.run((id, path) => window.ade.readDocument(id, path).then(() => 'read', () => 'refused'), id, path)
    assert.equal(await read('src/deep/app.ts'), 'read')
    for (const path of ['image.png', 'link.txt', 'src', '../secret.txt']) assert.equal(await read(path), 'refused', path)
  })

  test('runs a code block in the terminal of the thread', async (t) => {
    const box = sandbox(t)
    // The shell reads and writes only here, and not the startup files and the history of who runs the tests.
    writeFileSync(join(box.dir, '.zshrc'), '')
    Object.assign(process.env, { SHELL: '/bin/zsh', ZDOTDIR: box.dir })
    const app = await openApp(t, box)
    let blocks = 0
    const say = async (code) => {
      await app.say(`code: ${code}`)
      blocks++
      await until('the code block', () => app.run((blocks) => document.querySelectorAll('.code-block').length === blocks, blocks))
      return app.idle()
    }
    /** Clicks the button of the last block. */
    const runLast = () =>
      until('the button that runs the code', () =>
        app.run(() => {
          const button = [...[...document.querySelectorAll('.code-block')].at(-1).querySelectorAll('button')].find((button) => button.innerText.trim() === 'Run code')
          if (!button || button.disabled) return false
          button.click()
          return true
        })
      )
    const { id, worktree } = await say('# Where am I\\npwd > where.txt\\necho one >> lines.txt\\necho two >> lines.txt')
    const file = (name) => join(worktree.path, name)
    const text = (name) => existsSync(file(name)) && readFileSync(file(name), 'utf8')

    // With the terminal closed, it opens in the folder of the agent, and every line runs once, in order.
    await runLast()
    await until('the lines to run', () => text('lines.txt') === 'one\ntwo\n')
    assert.equal(text('where.txt').trim(), worktree.path)
    await until('the terminal', () => app.run(() => Boolean(document.querySelector('.terminal-host .xterm'))))

    // What the person left half-written does not join the code.
    await app.run((id) => window.ade.writeTerminal(id, 'touch half-'), id)
    await say('touch whole.txt')
    await runLast()
    await until('the second command', () => text('whole.txt') === '')
    assert.equal(existsSync(file('half-touch')), false)

    // A running program does not receive the code.
    await app.run((id) => window.ade.writeTerminal(id, 'cat > typed.txt\r'), id)
    await until('the program to start', () => text('typed.txt') === '')
    await say('touch busy.txt')
    await runLast()
    await until('the warning', () => app.run(() => document.querySelector('dialog[open]')?.innerText.includes('The terminal is busy')))
    await app.click('Got it')
    const runs = (code) => app.run((id, code) => window.ade.runInTerminal(id, code).then(() => 'ran', () => 'refused'), id, code)
    assert.equal(await runs('touch busy.txt'), 'refused')
    await app.run((id) => window.ade.writeTerminal(id, '\x03'), id)
    await until('the prompt to be back', async () => (await runs('touch free.txt')) === 'ran')
    await until('the command after it', () => text('free.txt') === '')
    assert.equal(text('typed.txt'), '')
    assert.equal(existsSync(file('busy.txt')), false)

    // An escape could end the paste early, and a reversed text could show another command.
    for (const hidden of ['\x1b[201~', '\u202e']) assert.equal(await runs(`touch hidden.txt ${hidden}`), 'refused')

    // After the shell ends, the same panel goes on with another one.
    await app.run((id) => window.ade.writeTerminal(id, 'exit\r'), id)
    await until('the shell to end', () => app.run(() => Boolean(document.querySelector('.terminal-restart'))))
    assert.equal(await runs('touch again.txt'), 'ran')
    await until('the command in the new shell', () => text('again.txt') === '')
    await until('the panel to go on', () => app.run(() => !document.querySelector('.terminal-restart')))
    assert.equal(existsSync(file('hidden.txt')), false)
  })
})
