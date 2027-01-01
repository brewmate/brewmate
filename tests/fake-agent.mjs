#!/usr/bin/env node
// Um agente de mentira: fala os protocolos do Claude Code, do Codex, do Grok e do Devin, sem modelo e sem custo.
// A primeira linha da mensagem diz o que ele faz:
//   run: <comando>  pede aprovação e roda o comando
//   plan            grava NOTES.md e propõe um plano (só o Claude Code)
//   code: <shell>   answers with the command in a code block; `\n` breaks the line
//   wait            começa a responder e só para quando interrompido
//   fail            termina o turno com erro
//   crash           o processo cai no meio do turno
//   outra coisa     responde "<agente> #<n>: <mensagem>", com n = mensagens que a sessão já recebeu
// `FAKE_AGENT_DIR` guarda as sessões, para retomar depois de reabrir o app, e tudo o que chegou.
import { execSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const args = process.argv.slice(2)
const agent = args.includes('app-server') ? 'codex' : args.includes('stdio') && args.includes('agent') ? 'grok' : args.includes('acp') ? 'devin' : 'claude'
if (args.includes('--version')) {
  console.log('0.0.0 (fake agent)')
  process.exit()
}

const dir = process.env.FAKE_AGENT_DIR
if (!dir) throw new Error('Set FAKE_AGENT_DIR')
mkdirSync(dir, { recursive: true })

const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`)
const sessionFile = (id) => join(dir, `${agent}-${id}.json`)
const known = (id) => existsSync(sessionFile(id))
const start = (id) => writeFileSync(sessionFile(id), '0')

let interrupt = () => {}

/** O roteiro, igual para todos; `io` traduz para o protocolo de cada um. */
async function play(session, text, io) {
  const count = Number(readFileSync(sessionFile(session), 'utf8')) + 1
  writeFileSync(sessionFile(session), String(count))
  appendFileSync(join(dir, 'received.jsonl'), `${JSON.stringify({ agent, session, count, text })}\n`)
  const interrupted = new Promise((resolve) => (interrupt = () => resolve('interrupted')))
  const [line] = text.split('\n')
  if (line === 'crash') {
    io.say('About to crash')
    process.stderr.write('fake agent crashed\n')
    setTimeout(() => process.exit(3), 50)
    return new Promise(() => {})
  }
  if (line === 'fail') return 'failed'
  if (line === 'wait') {
    io.say('Working on it')
    return interrupted
  }
  if (line === 'plan') {
    const file = join(process.cwd(), 'NOTES.md')
    writeFileSync(file, '# Release notes\n\nWritten by the fake agent.\n')
    io.wrote(file)
    const plan = '# Ship the panel\n\n1. Read the code\n2. Change `src/app.ts`\n\n## Checks\n\n- Run the tests\n'
    const allowed = await Promise.race([io.approve(plan, 'ExitPlanMode', { plan }), interrupted])
    if (allowed === 'interrupted') return allowed
    io.ran(plan, allowed, allowed ? 'Approved' : 'Declined')
    io.say(allowed ? 'Following the plan. See `NOTES.md`.' : 'Plan declined')
    return 'done'
  }
  if (line.startsWith('code: ')) {
    io.say(`Try this:\n\n\`\`\`bash\n${line.slice(6).replaceAll('\\n', '\n')}\n\`\`\`\n`)
    return 'done'
  }
  if (line.startsWith('run: ')) {
    const command = line.slice(5)
    const allowed = await Promise.race([io.approve(command), interrupted])
    if (allowed === 'interrupted') return allowed
    const output = allowed ? execSync(command, { encoding: 'utf8' }) : 'Declined'
    io.ran(command, allowed, output)
    io.say(allowed ? 'Command finished' : 'Command declined')
    return 'done'
  }
  io.say(`${agent} #${count}: ${line}`)
  return 'done'
}

const lines = createInterface({ input: process.stdin })
lines.on('close', () => process.exit())
const listen = (handle) => lines.on('line', (line) => line.trim() && handle(JSON.parse(line)))

/** Pedidos feitos ao app, à espera da resposta. */
const waiting = new Map()
const ask = (id, message) => {
  send(message)
  return new Promise((resolve) => waiting.set(id, resolve))
}

function claude() {
  const after = (flag) => args[args.indexOf(flag) + 1]
  const resumed = args.includes('--resume') ? after('--resume') : args.find((arg) => arg.startsWith('--resume='))?.slice(9)
  if (resumed && !known(resumed)) {
    process.stderr.write(`No conversation found with session ID: ${resumed}\n`)
    process.exit(1)
  }
  const session = resumed ?? randomUUID()
  if (!resumed) start(session)
  const emit = (message) => send({ parent_tool_use_id: null, session_id: session, uuid: randomUUID(), ...message })
  const assistant = (id, block) => emit({ type: 'assistant', message: { id, type: 'message', role: 'assistant', model: 'fake', content: [block] } })
  let tool
  const io = {
    say(text) {
      const id = `msg_${randomUUID()}`
      const event = (event) => emit({ type: 'stream_event', event })
      event({ type: 'message_start', message: { id, type: 'message', role: 'assistant', content: [] } })
      event({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
      for (const part of text.match(/.{1,8}/gs)) event({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: part } })
      assistant(id, { type: 'text', text })
      event({ type: 'content_block_stop', index: 0 })
      event({ type: 'message_stop' })
    },
    wrote(path) {
      tool = `toolu_${randomUUID()}`
      assistant(`msg_${randomUUID()}`, { type: 'tool_use', id: tool, name: 'Write', input: { file_path: path, content: '' } })
      io.ran('', true, 'Written')
    },
    async approve(command, name = 'Bash', input = { command }) {
      tool = `toolu_${randomUUID()}`
      assistant(`msg_${randomUUID()}`, { type: 'tool_use', id: tool, name, input })
      const id = randomUUID()
      const request = { subtype: 'can_use_tool', tool_name: name, input, tool_use_id: tool }
      return (await ask(id, { type: 'control_request', request_id: id, request })).behavior === 'allow'
    },
    ran: (_command, allowed, output) =>
      emit({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: tool, content: output, is_error: !allowed }] } })
  }
  let turns = Promise.resolve()
  listen((message) => {
    if (message.type === 'control_response') return waiting.get(message.response.request_id)?.(message.response.response)
    if (message.type === 'control_request') {
      const { subtype } = message.request
      if (subtype === 'interrupt') interrupt()
      const response =
        subtype === 'initialize'
          ? { commands: [], agents: [], output_style: 'default', available_output_styles: [], account: {}, models: [{ value: 'default', displayName: 'Default', description: '' }, { value: 'fake', displayName: 'Fake', description: '' }] }
          : subtype === 'get_context_usage'
            ? { percentage: 10, model: 'fake' }
            : {}
      return send({ type: 'control_response', response: { subtype: 'success', request_id: message.request_id, response } })
    }
    if (message.type !== 'user') return
    const { content } = message.message
    const text = typeof content === 'string' ? content : content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n')
    turns = turns.then(async () => {
      emit({ type: 'system', subtype: 'init', cwd: process.cwd(), model: 'fake', permissionMode: 'default', tools: ['Bash'], mcp_servers: [], slash_commands: [] })
      const end = await play(session, text, io)
      const base = { type: 'result', duration_ms: 1, duration_api_ms: 1, num_turns: 1, total_cost_usd: 0, usage: {}, modelUsage: {}, permission_denials: [] }
      if (end === 'done') emit({ ...base, subtype: 'success', is_error: false, result: '' })
      else emit({ ...base, subtype: 'error_during_execution', is_error: true, errors: [end === 'failed' ? 'fake failure' : 'interrupted'] })
    })
  })
}

/** O que Codex e Grok têm em comum: JSON-RPC, uma mensagem por linha. */
function rpc(envelope, handlers) {
  listen(async ({ id, method, params, result }) => {
    if (!method) return waiting.get(id)?.(result)
    const reply = (body) => id !== undefined && send({ ...envelope, id, ...body })
    if (!handlers[method]) return reply({ error: { code: -32601, message: `Unsupported: ${method}` } })
    try {
      reply({ result: (await handlers[method](params ?? {})) ?? {} })
    } catch (error) {
      reply({ error: { code: error.code ?? -32000, message: error.message } })
    }
  })
  return {
    notify: (method, params) => send({ ...envelope, method, params }),
    request: (method, params) => {
      const id = randomUUID()
      return ask(id, { ...envelope, id, method, params })
    }
  }
}

function codex() {
  const open = (id) => ({ thread: { id }, model: 'fake', approvalPolicy: 'untrusted', approvalsReviewer: 'user', sandbox: { type: 'workspaceWrite' } })
  const { notify, request } = rpc({}, {
    initialize: () => ({}),
    initialized: () => ({}),
    'account/read': () => ({ account: { type: 'chatgpt' }, requiresOpenaiAuth: true }),
    'model/list': () => ({ data: [{ model: 'fake', displayName: 'Fake', description: '', hidden: false, isDefault: true }], nextCursor: null }),
    'config/read': () => ({ config: { model: 'fake' } }),
    'thread/start': () => {
      const id = randomUUID()
      start(id)
      return open(id)
    },
    'thread/resume': ({ threadId }) => {
      if (!known(threadId)) throw new Error(`no rollout found for thread id ${threadId}`)
      return open(threadId)
    },
    'turn/interrupt': () => interrupt(),
    'turn/start': ({ threadId, input }) => {
      const turnId = randomUUID()
      const turn = (status, error = null) => ({ threadId, turn: { id: turnId, status, error } })
      const item = (when, item) => notify(`item/${when}`, { threadId, turnId, item })
      const text = input.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n')
      let call
      const io = {
        say(text) {
          const id = randomUUID()
          item('started', { type: 'agentMessage', id, text: '' })
          for (const delta of text.match(/.{1,8}/gs)) notify('item/agentMessage/delta', { threadId, turnId, itemId: id, delta })
          item('completed', { type: 'agentMessage', id, text })
        },
        async approve(command) {
          call = { type: 'commandExecution', id: randomUUID(), command, cwd: process.cwd(), aggregatedOutput: null, exitCode: null }
          item('started', { ...call, status: 'inProgress' })
          const params = { threadId, turnId, itemId: call.id, command, cwd: process.cwd(), availableDecisions: ['accept', 'decline', 'cancel'] }
          return (await request('item/commandExecution/requestApproval', params)).decision === 'accept'
        },
        ran: (_command, allowed, output) => item('completed', { ...call, status: allowed ? 'completed' : 'declined', aggregatedOutput: output, exitCode: allowed ? 0 : null })
      }
      // O turno começa depois da resposta a este pedido, como no Codex.
      setImmediate(async () => {
        notify('turn/started', turn('inProgress'))
        const end = await play(threadId, text, io)
        const failure = { message: 'fake failure', codexErrorInfo: null, additionalDetails: null }
        notify('turn/completed', end === 'done' ? turn('completed') : end === 'failed' ? turn('failed', failure) : turn('interrupted'))
      })
      return { turn: { id: turnId, status: 'inProgress', error: null } }
    }
  })
}

function grok() {
  const models = { currentModelId: 'fake', availableModels: [{ modelId: 'fake', name: 'Fake' }] }
  const { notify, request } = rpc({ jsonrpc: '2.0' }, {
    initialize: () => ({ protocolVersion: 1, authMethods: [{ id: 'cached_token' }], _meta: { modelState: models } }),
    authenticate: () => ({}),
    'session/new': () => {
      const sessionId = randomUUID()
      start(sessionId)
      return { sessionId, models }
    },
    'session/resume': ({ sessionId }) => {
      if (!known(sessionId)) throw Object.assign(new Error('Session not found'), { code: -32002 })
      return { sessionId, models }
    },
    'session/set_model': () => ({}),
    'session/cancel': () => interrupt(),
    'session/prompt': async ({ sessionId, prompt }) => {
      const update = (update) => notify('session/update', { sessionId, update })
      const text = prompt.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n')
      let toolCall
      const end = await play(sessionId, text, {
        say: (text) => text.match(/.{1,8}/gs).forEach((part) => update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: part } })),
        async approve(command) {
          toolCall = { toolCallId: randomUUID(), title: command, kind: 'execute', rawInput: { variant: 'Bash', command } }
          update({ sessionUpdate: 'tool_call', ...toolCall, status: 'pending' })
          const options = [
            { optionId: 'allow-once', name: 'Allow', kind: 'allow_once' },
            { optionId: 'reject-once', name: 'Reject', kind: 'reject_once' }
          ]
          const { outcome } = await request('session/request_permission', { sessionId, toolCall, options })
          return outcome.optionId === 'allow-once'
        },
        ran: (_command, allowed, output) =>
          update({ sessionUpdate: 'tool_call_update', toolCallId: toolCall.toolCallId, status: allowed ? 'completed' : 'failed', content: [{ type: 'content', content: { type: 'text', text: output } }] })
      })
      if (end === 'failed') throw new Error('fake failure')
      return { stopReason: end === 'done' ? 'end_turn' : 'cancelled' }
    }
  })
}

function devin() {
  const MODES = ['accept-edits', 'smart', 'ask', 'plan', 'bypass']
  const values = { mode: 'accept-edits', model: 'fake' }
  const settings = () => ({
    configOptions: [
      { id: 'mode', type: 'select', currentValue: values.mode, options: MODES.map((value) => ({ value, name: value })) },
      { id: 'model', type: 'select', currentValue: values.model, options: [{ value: 'fake', name: 'Fake' }] }
    ]
  })
  const { notify, request } = rpc({ jsonrpc: '2.0' }, {
    initialize: () => ({ protocolVersion: 1, authMethods: [{ id: 'devin-browser' }] }),
    'session/new': () => {
      const sessionId = randomUUID()
      start(sessionId)
      return { sessionId, ...settings() }
    },
    'session/load': ({ sessionId }) => {
      if (!known(sessionId)) throw Object.assign(new Error('Session not found'), { code: -32016 })
      // Como o de verdade, repete o histórico, que o app já tem.
      notify('session/update', { sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Repeated history' } } })
      return settings()
    },
    'session/delete': () => ({}),
    'session/set_config_option': ({ sessionId, configId, value }) => {
      // Um modo desconhecido é ignorado sem erro.
      if (configId !== 'mode' || MODES.includes(value)) values[configId] = value
      if (configId === 'mode') notify('session/update', { sessionId, update: { sessionUpdate: 'current_mode_update', currentModeId: values.mode } })
      return settings()
    },
    'session/cancel': () => interrupt(),
    'session/prompt': async ({ sessionId, prompt }) => {
      const update = (update) => notify('session/update', { sessionId, update })
      const text = prompt.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n')
      let toolCall
      const end = await play(sessionId, text, {
        say: (text) => text.match(/.{1,8}/gs).forEach((part) => update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: part } })),
        async approve(command) {
          toolCall = { toolCallId: randomUUID(), title: command, kind: 'execute', rawInput: { command } }
          update({ sessionUpdate: 'tool_call', ...toolCall, status: 'pending' })
          const options = [
            { optionId: 'allow_always', name: 'Always', kind: 'allow_always' },
            { optionId: 'allow_once', name: 'Yes', kind: 'allow_once' },
            { optionId: 'reject_once', name: 'No', kind: 'reject_once' }
          ]
          const { outcome } = await request('session/request_permission', { sessionId, toolCall, options })
          return outcome.optionId === 'allow_once'
        },
        ran: (_command, allowed, output) =>
          update({ sessionUpdate: 'tool_call_update', toolCallId: toolCall.toolCallId, status: allowed ? 'completed' : 'failed', content: [{ type: 'content', content: { type: 'text', text: output } }] })
      })
      if (end === 'failed') throw new Error('fake failure')
      return { stopReason: end === 'done' ? 'end_turn' : 'cancelled' }
    }
  })
}

;({ claude, codex, grok, devin })[agent]()
