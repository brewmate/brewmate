import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import type { AdeApi, AppEvent, Confirmation } from '../shared/types'

const api: AdeApi = {
  onQuestion: (listener) => {
    const handler = (_event: IpcRendererEvent, question: Confirmation): void => listener(question)
    ipcRenderer.on('question', handler)
    return () => ipcRenderer.off('question', handler)
  },
  answerQuestion: (id, yes) => ipcRenderer.send('answerQuestion', id, yes),
  getState: () => ipcRenderer.invoke('getState'),
  addProject: () => ipcRenderer.invoke('addProject'),
  create: (options) => ipcRenderer.invoke('create', options),
  load: (id) => ipcRenderer.invoke('load', id),
  listPulls: () => ipcRenderer.invoke('listPulls'),
  readPull: (ref) => ipcRenderer.invoke('readPull', ref),
  promptPull: (prompt) => ipcRenderer.invoke('promptPull', prompt),
  openOnGitHub: (url) => ipcRenderer.invoke('openOnGitHub', url),
  send: (id, text, images, mentions) => ipcRenderer.invoke('send', id, text, images, mentions),
  interrupt: (id) => ipcRenderer.invoke('interrupt', id),
  answer: (id, promptId, answer) => ipcRenderer.invoke('answer', id, promptId, answer),
  setArchived: (id, archived) => ipcRenderer.invoke('setArchived', id, archived),
  isolation: (cwd) => ipcRenderer.invoke('isolation', cwd),
  rename: (id, title) => ipcRenderer.invoke('rename', id, title),
  setPinned: (id, pinned) => ipcRenderer.invoke('setPinned', id, pinned),
  snooze: (id, until) => ipcRenderer.invoke('snooze', id, until),
  reviewer: (id) => ipcRenderer.invoke('reviewer', id),
  review: (id) => ipcRenderer.invoke('review', id),
  applyReview: (id) => ipcRenderer.invoke('applyReview', id),
  remove: (id) => ipcRenderer.invoke('remove', id),
  removeWorktree: (id) => ipcRenderer.invoke('removeWorktree', id),
  openTerminal: (id, cols, rows) => ipcRenderer.invoke('openTerminal', id, cols, rows),
  writeTerminal: (id, data) => ipcRenderer.send('writeTerminal', id, data),
  resizeTerminal: (id, cols, rows) => ipcRenderer.send('resizeTerminal', id, cols, rows),
  runInTerminal: (id, code) => ipcRenderer.invoke('runInTerminal', id, code),
  closeTerminal: (id) => ipcRenderer.invoke('closeTerminal', id),
  onTerminal: (listener) => {
    const handle = (_event: unknown, event: Parameters<typeof listener>[0]) => listener(event)
    ipcRenderer.on('terminal', handle)
    return () => void ipcRenderer.removeListener('terminal', handle)
  },
  saveSettings: (settings) => ipcRenderer.invoke('saveSettings', settings),
  detectAgents: () => ipcRenderer.invoke('detectAgents'),
  connectGateway: (id, key, plan) => ipcRenderer.invoke('connectGateway', id, key, plan),
  disconnectGateway: (id) => ipcRenderer.invoke('disconnectGateway', id),
  saveBot: (input) => ipcRenderer.invoke('saveBot', input),
  removeBot: (id) => ipcRenderer.invoke('removeBot', id),
  reorderBots: (ids) => ipcRenderer.invoke('reorderBots', ids),
  saveTask: (input) => ipcRenderer.invoke('saveTask', input),
  removeTask: (id) => ipcRenderer.invoke('removeTask', id),
  reorderTasks: (ids) => ipcRenderer.invoke('reorderTasks', ids),
  startTask: (id, columnId) => ipcRenderer.invoke('startTask', id, columnId),
  saveColumn: (input) => ipcRenderer.invoke('saveColumn', input),
  removeColumn: (id) => ipcRenderer.invoke('removeColumn', id),
  moveThread: (id, columnId) => ipcRenderer.invoke('moveThread', id, columnId),
  saveRoutine: (input) => ipcRenderer.invoke('saveRoutine', input),
  removeRoutine: (id) => ipcRenderer.invoke('removeRoutine', id),
  runRoutine: (id) => ipcRenderer.invoke('runRoutine', id),
  openMemory: (id) => ipcRenderer.invoke('openMemory', id),
  voiceLocales: () => ipcRenderer.invoke('voiceLocales'),
  startVoice: (locale) => ipcRenderer.invoke('startVoice', locale),
  sendVoice: (chunk) => ipcRenderer.send('sendVoice', chunk),
  finishVoice: () => ipcRenderer.send('finishVoice'),
  cancelVoice: () => ipcRenderer.send('cancelVoice'),
  onVoice: (listener) => {
    const handle = (_event: unknown, event: Parameters<typeof listener>[0]) => listener(event)
    ipcRenderer.on('voice', handle)
    return () => void ipcRenderer.removeListener('voice', handle)
  },
  dictate: () => ipcRenderer.send('dictate'),
  listModels: (provider) => ipcRenderer.invoke('listModels', provider),
  setModel: (id, model) => ipcRenderer.invoke('setModel', id, model),
  setMode: (id, mode) => ipcRenderer.invoke('setMode', id, mode),
  setProvider: (id, provider) => ipcRenderer.invoke('setProvider', id, provider),
  listFiles: (place) => ipcRenderer.invoke('listFiles', place),
  listCommands: (place, provider) => ipcRenderer.invoke('listCommands', place, provider),
  pathOf: (file) => webUtils.getPathForFile(file),
  getGitState: (id) => ipcRenderer.invoke('getGitState', id),
  commit: (id, message) => ipcRenderer.invoke('commit', id, message),
  push: (id) => ipcRenderer.invoke('push', id),
  openPullRequest: (id) => ipcRenderer.invoke('openPullRequest', id),
  getChanges: (id) => ipcRenderer.invoke('getChanges', id),
  getFileDiff: (id, path) => ipcRenderer.invoke('getFileDiff', id, path),
  readDocument: (id, path) => ipcRenderer.invoke('readDocument', id, path),
  openFolder: (id) => ipcRenderer.invoke('openFolder', id),
  onEvent: (listener) => {
    const handler = (_event: IpcRendererEvent, event: AppEvent): void => listener(event)
    ipcRenderer.on('event', handler)
    return () => ipcRenderer.off('event', handler)
  }
}

contextBridge.exposeInMainWorld('ade', api)
