import { contextBridge, ipcRenderer } from 'electron'
import { API_METHODS, channelOf, type Api } from '../shared/api'

// The bridge: each method of the API becomes a request to the main process.
// Nothing else of Electron or Node reaches the page.
const api = Object.fromEntries(
  API_METHODS.map((method) => [
    method,
    (...args: unknown[]) => ipcRenderer.invoke(channelOf(method), ...args)
  ])
) as unknown as Api

contextBridge.exposeInMainWorld('api', api)
