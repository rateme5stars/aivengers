import { contextBridge, ipcRenderer, webUtils } from 'electron'
import {
  API_METHODS,
  channelOf,
  ROOM_CHANNEL,
  SNAPSHOT_CHANNEL,
  TERMINAL_CHANNEL,
  type Api,
  type ApiEvents,
  type ApiLocal,
  type RoomState,
  type SessionSnapshot,
  type TerminalEvent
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
  onRoom(listener) {
    const handler = (_event: Electron.IpcRendererEvent, session: string, state: RoomState): void =>
      listener(session, state)
    ipcRenderer.on(ROOM_CHANNEL, handler)
    return () => ipcRenderer.removeListener(ROOM_CHANNEL, handler)
  },
  onTerminal(listener) {
    const handler = (
      _event: Electron.IpcRendererEvent,
      session: string,
      terminal: string,
      event: TerminalEvent
    ): void => listener(session, terminal, event)
    ipcRenderer.on(TERMINAL_CHANNEL, handler)
    return () => ipcRenderer.removeListener(TERMINAL_CHANNEL, handler)
  }
}

const local: ApiLocal = {
  filePathOf: (file) => webUtils.getPathForFile(file)
}

contextBridge.exposeInMainWorld('api', { ...api, ...events, ...local })
