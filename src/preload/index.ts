import { contextBridge, ipcRenderer, webUtils } from 'electron'
import {
  API_METHODS,
  channelOf,
  QUESTIONS_CHANNEL,
  SNAPSHOT_CHANNEL,
  type Api,
  type ApiEvents,
  type ApiLocal,
  type QuestionsForUser,
  type SessionSnapshot
} from '../shared/api'

// The bridge: each method of the API becomes a request to the main process,
// and what the main process sends unasked reaches the listeners of the page.
// Nothing else of Electron or Node reaches the page.
const api = Object.fromEntries(
  API_METHODS.map((method) => [
    method,
    (...args: unknown[]) => ipcRenderer.invoke(channelOf(method), ...args)
  ])
) as unknown as Api

const events: ApiEvents = {
  onSnapshot(listener) {
    const handler = (_event: Electron.IpcRendererEvent, snapshot: SessionSnapshot): void =>
      listener(snapshot)
    ipcRenderer.on(SNAPSHOT_CHANNEL, handler)
    return () => ipcRenderer.removeListener(SNAPSHOT_CHANNEL, handler)
  },
  onQuestions(listener) {
    const handler = (
      _event: Electron.IpcRendererEvent,
      session: string,
      questions: QuestionsForUser | null
    ): void => listener(session, questions)
    ipcRenderer.on(QUESTIONS_CHANNEL, handler)
    return () => ipcRenderer.removeListener(QUESTIONS_CHANNEL, handler)
  }
}

const local: ApiLocal = {
  filePathOf: (file) => webUtils.getPathForFile(file)
}

contextBridge.exposeInMainWorld('api', { ...api, ...events, ...local })
