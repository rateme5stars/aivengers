import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { API_METHODS, channelOf, type Api } from '../shared/api'
import { listAgents } from './agents/agents'
import { readCatalog } from './agents/catalog/catalog'
import { listFolder } from './folders'
import { startSession } from './session/start'
import type { RecentProjects } from './projects'

/** The answers of the main process to the requests of the interface. */
export function createApi(recent: RecentProjects): Api {
  return {
    async openProject() {
      const options: Electron.OpenDialogOptions = {
        title: 'Open project',
        properties: ['openDirectory', 'createDirectory']
      }
      const window = BrowserWindow.getFocusedWindow()
      const result = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options)
      const [path] = result.filePaths
      if (result.canceled || path === undefined) return null
      return recent.add(path)
    },
    recentProjects: () => recent.list(),
    reopenProject: (path) => recent.reopen(path),
    renameProject: (path, name) => recent.rename(path, name),
    removeProject: (path) => recent.remove(path),
    async listFolder(project, path) {
      // Only the folders of a project the user opened.
      if (!(await recent.has(project))) throw new Error('This project is not in the list.')
      return listFolder(project, path)
    },
    agents: () => listAgents(),
    catalog: (name) => readCatalog(name, { name: 'aivengers', version: app.getVersion() }),
    startSession: (request) => startSession(request, { isOpened: (path) => recent.has(path) })
  }
}

/** Answers each request of the interface on its IPC channel. */
export function registerApi(api: Api): void {
  for (const method of API_METHODS) {
    const answer = api[method] as (...args: unknown[]) => Promise<unknown>
    ipcMain.handle(channelOf(method), (_event, ...args: unknown[]) => answer(...args))
  }
}
