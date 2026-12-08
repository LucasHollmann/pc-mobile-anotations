import { app, BrowserWindow, ipcMain } from 'electron'
import path from 'node:path'
import { CATEGORY_ICONS, createNotesDatabase, type CategoryInput, type NoteInput } from './database/database'
import { createHttpServer, getPrivateNetworkInterfaces } from './server/httpServer'
import { createWebSocketServer } from './server/websocketServer'

const configuredPort = process.env.LAN_SYNC_PORT
const port = configuredPort === undefined ? 47831 : Number(configuredPort)
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('LAN_SYNC_PORT must be an integer between 1 and 65535.')
}
let mainWindow: BrowserWindow | undefined
let database: ReturnType<typeof createNotesDatabase> | undefined
let lanServer: ReturnType<typeof createWebSocketServer> | undefined
let httpServer: ReturnType<typeof createHttpServer> | undefined
let shuttingDown = false
let serverStatus: 'starting' | 'online' | 'offline' | 'error' = 'offline'
let serverMessage: string | undefined
let connectionStatus: 'connected' | 'disconnected' = 'disconnected'
let connectionDeviceName: string | undefined
let networkAddresses: string[] = []

const MAX_TITLE_LENGTH = 200
const MAX_DESCRIPTION_LENGTH = 20_000
const MAX_IMAGE_DATA_LENGTH = 700_000
const MAX_CATEGORY_NAME_LENGTH = 80

function sendToRenderer(channel: string, ...args: unknown[]) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, ...args)
  }
}

function isValidNoteInput(value: unknown): value is NoteInput {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.title === 'string' && candidate.title.trim().length > 0 && candidate.title.length <= MAX_TITLE_LENGTH &&
    typeof candidate.description === 'string' && candidate.description.length <= MAX_DESCRIPTION_LENGTH &&
    (candidate.imageData === null ||
      (typeof candidate.imageData === 'string' && candidate.imageData.length <= MAX_IMAGE_DATA_LENGTH)) &&
    (candidate.categoryId === null ||
      (typeof candidate.categoryId === 'string' && candidate.categoryId.length > 0 && candidate.categoryId.length <= 128))
  )
}

function isValidCategoryInput(value: unknown): value is CategoryInput {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.name === 'string' && candidate.name.trim().length > 0 && candidate.name.length <= MAX_CATEGORY_NAME_LENGTH &&
    typeof candidate.icon === 'string' && (CATEGORY_ICONS as readonly string[]).includes(candidate.icon) &&
    (candidate.imageData === null ||
      (typeof candidate.imageData === 'string' && candidate.imageData.length <= MAX_IMAGE_DATA_LENGTH))
  )
}

function registerIpcHandlers() {
  ipcMain.handle('notes:list', () => {
    if (!database) throw new Error('Local database has not been initialized.')
    return database.listNotes()
  })

  ipcMain.handle('notes:create', (_event, input: unknown) => {
    if (!database) throw new Error('Local database has not been initialized.')
    if (!isValidNoteInput(input)) throw new TypeError('Invalid note input.')
    return database.createNote(input)
  })

  ipcMain.handle('notes:update', (_event, id: unknown, input: unknown) => {
    if (!database) throw new Error('Local database has not been initialized.')
    if (typeof id !== 'string' || !id) throw new TypeError('Invalid note id.')
    if (!isValidNoteInput(input)) throw new TypeError('Invalid note input.')
    return database.updateNote(id, input)
  })

  ipcMain.handle('notes:delete', (_event, id: unknown) => {
    if (!database) throw new Error('Local database has not been initialized.')
    if (typeof id !== 'string' || !id) throw new TypeError('Invalid note id.')
    database.deleteNote(id)
  })

  ipcMain.handle('notes:sync', async () => {
    if (!lanServer) throw new Error('LAN server has not been initialized.')
    if (!database) throw new Error('Local database has not been initialized.')
    const result = await lanServer.syncNotes()
    return { ...result, notes: database.listNotes(), categories: database.listCategories() }
  })

  ipcMain.handle('categories:list', () => {
    if (!database) throw new Error('Local database has not been initialized.')
    return database.listCategories()
  })

  ipcMain.handle('categories:create', (_event, input: unknown) => {
    if (!database) throw new Error('Local database has not been initialized.')
    if (!isValidCategoryInput(input)) throw new TypeError('Invalid category input.')
    return database.createCategory(input)
  })

  ipcMain.handle('categories:update', (_event, id: unknown, input: unknown) => {
    if (!database) throw new Error('Local database has not been initialized.')
    if (typeof id !== 'string' || !id) throw new TypeError('Invalid category id.')
    if (!isValidCategoryInput(input)) throw new TypeError('Invalid category input.')
    return database.updateCategory(id, input)
  })

  ipcMain.handle('categories:delete', (_event, id: unknown) => {
    if (!database) throw new Error('Local database has not been initialized.')
    if (typeof id !== 'string' || !id) throw new TypeError('Invalid category id.')
    database.deleteCategory(id)
    return database.listNotes()
  })

  ipcMain.handle('pairing:generate-code', () => {
    if (!lanServer) throw new Error('LAN server has not been initialized.')
    return lanServer.generatePairingCode()
  })

  ipcMain.handle('server:get-state', () => ({
    server: { status: serverStatus, message: serverMessage },
    connection: { status: connectionStatus, deviceName: connectionDeviceName },
    addresses: networkAddresses,
    port,
  }))
}

async function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 960,
    height: 760,
    minWidth: 640,
    minHeight: 560,
    icon: path.join(__dirname, '../resources/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  const devServerUrl = process.env.LAN_SYNC_DEV_SERVER_URL
  if (devServerUrl) {
    await mainWindow.loadURL(devServerUrl)
  } else {
    await mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
  }

  mainWindow.on('closed', () => {
    mainWindow = undefined
  })
}

async function startLanServer() {
  try {
    if (!database) throw new Error('Local database has not been initialized.')

    httpServer = createHttpServer(port)
    lanServer = createWebSocketServer(httpServer.servers, database, {
      onServerStatus: (status, message) => {
        serverStatus = status
        serverMessage = message
        sendToRenderer('server:status', { status, message })
      },
      onConnectionStatus: (status, deviceName) => {
        connectionStatus = status
        connectionDeviceName = deviceName
        sendToRenderer('connection:status', { status, deviceName })
      },
      onNetworkAddresses: (addresses) => {
        networkAddresses = addresses
        sendToRenderer('network:addresses', addresses)
      },
      onNotesChanged: (notes, categories) => {
        sendToRenderer('notes:updated', notes, categories)
      },
    }, httpServer.addresses)

    await lanServer.start(port)
  } catch (error) {
    serverStatus = 'error'
    serverMessage = error instanceof Error ? error.message : 'Unable to start local LAN server.'
    console.error('Failed to start the local LAN server:', error)
  }
}

async function shutdown() {
  if (shuttingDown) return
  shuttingDown = true

  if (lanServer) {
    await lanServer.close()
  }
  if (httpServer) {
    await httpServer.close()
  }
  database?.close()
}

app.whenReady().then(async () => {
  app.setName('LAN Sync Notes')
  database = createNotesDatabase({ userDataDir: app.getPath('userData') })
  registerIpcHandlers()
  await startLanServer()
  await createMainWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createMainWindow()
    }
  })
})

app.on('before-quit', (event) => {
  if (shuttingDown) return
  event.preventDefault()
  void shutdown().finally(() => app.quit())
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

process.on('SIGINT', () => {
  void shutdown().finally(() => app.quit())
})

export { getPrivateNetworkInterfaces }
