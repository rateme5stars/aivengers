import { app, shell, BrowserWindow } from 'electron'
import { homedir } from 'os'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { createApi, registerApi } from './api'
import { RecentProjects } from './projects'
import { SessionStore } from './session/store'

// The app keeps its data in ~/.aivengers, as the agent CLIs keep theirs in
// ~/.claude or ~/.codex. What Electron keeps for itself, its caches, stays in
// the folder Electron gives the app. A test of the whole app names a folder of
// its own for both, so that it never touches the data of the user.
const testData = process.env['AIVENGERS_DATA']
if (testData) app.setPath('userData', testData)
const dataDir = testData || join(homedir(), '.aivengers')

// A test of the whole app runs while the user works in other windows: with
// this set, the app stays behind them. Its window is made and works, but is
// never shown, and on macOS the app stays out of the Dock.
const inBackground = process.env['AIVENGERS_BACKGROUND'] === '1'
if (inBackground && process.platform === 'darwin') app.setActivationPolicy('accessory')

function createWindow(): void {
  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true
    }
  })

  mainWindow.on('ready-to-show', () => {
    if (!inBackground) mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  // In development the app runs inside Electron's own bundle, so the Dock
  // would show Electron's icon. A packaged app takes its icon from its bundle.
  if (is.dev && process.platform === 'darwin') app.dock?.setIcon(icon)

  // Set app user model id for windows
  electronApp.setAppUserModelId('com.aivengers.app')

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  // Zoom is left to the menu: without it the library stops Cmd/Ctrl + Minus
  // but not Cmd/Ctrl + =, so the window could grow and never shrink back.
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window, { zoom: true })
  })

  const recent = new RecentProjects(join(dataDir, 'projects.json'))
  const sessions = new SessionStore(dataDir)
  registerApi(createApi(recent, sessions))

  createWindow()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// In this file you can include the rest of your app's specific main process
// code. You can also put them in separate files and require them here.
