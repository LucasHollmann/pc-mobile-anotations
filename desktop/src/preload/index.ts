import { contextBridge, ipcRenderer } from 'electron'

export const CATEGORY_ICONS = [
  'folder',
  'star',
  'heart',
  'home',
  'briefcase',
  'book',
  'tag',
  'lightbulb',
  'cart',
  'calendar',
] as const

export type CategoryIcon = (typeof CATEGORY_ICONS)[number]

export type NoteData = {
  id: string
  title: string
  description: string
  imageData: string | null
  categoryId: string | null
  createdAt: string
  updatedAt: string
  version: number
  deleted: boolean
}

export type NoteInput = {
  title: string
  description: string
  imageData: string | null
  categoryId: string | null
}

export type CategoryData = {
  id: string
  name: string
  icon: CategoryIcon
  imageData: string | null
  createdAt: string
  updatedAt: string
  version: number
  deleted: boolean
}

export type CategoryInput = {
  name: string
  icon: CategoryIcon
  imageData: string | null
}

export type ServerStatusEvent = {
  status: 'starting' | 'online' | 'offline' | 'error'
  message?: string
}

export type ConnectionStatusEvent = {
  status: 'connected' | 'disconnected'
  deviceName?: string
}

export type SyncResult = {
  success: boolean
  message: string
  notes: NoteData[]
  categories: CategoryData[]
}

type PairingCode = {
  code: string
  expiresAt: number
}

function subscribe<Args extends unknown[]>(channel: string, listener: (...args: Args) => void) {
  const handler = (_event: Electron.IpcRendererEvent, ...args: Args) => listener(...args)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api = {
  listNotes: () => ipcRenderer.invoke('notes:list') as Promise<NoteData[]>,
  createNote: (input: NoteInput) => ipcRenderer.invoke('notes:create', input) as Promise<NoteData>,
  updateNote: (id: string, input: NoteInput) => ipcRenderer.invoke('notes:update', id, input) as Promise<NoteData>,
  deleteNote: (id: string) => ipcRenderer.invoke('notes:delete', id) as Promise<void>,
  syncNotes: () => ipcRenderer.invoke('notes:sync') as Promise<SyncResult>,
  listCategories: () => ipcRenderer.invoke('categories:list') as Promise<CategoryData[]>,
  createCategory: (input: CategoryInput) => ipcRenderer.invoke('categories:create', input) as Promise<CategoryData>,
  updateCategory: (id: string, input: CategoryInput) => ipcRenderer.invoke('categories:update', id, input) as Promise<CategoryData>,
  deleteCategory: (id: string) => ipcRenderer.invoke('categories:delete', id) as Promise<NoteData[]>,
  generatePairingCode: () => ipcRenderer.invoke('pairing:generate-code') as Promise<PairingCode>,
  getServerState: () => ipcRenderer.invoke('server:get-state') as Promise<{
    server: ServerStatusEvent
    connection: ConnectionStatusEvent
    addresses: string[]
    port: number
  }>,
  onServerStatus: (listener: (value: ServerStatusEvent) => void) => subscribe('server:status', listener),
  onConnectionStatus: (listener: (value: ConnectionStatusEvent) => void) => subscribe('connection:status', listener),
  onNetworkAddresses: (listener: (value: string[]) => void) => subscribe('network:addresses', listener),
  onNotesUpdated: (listener: (notes: NoteData[], categories: CategoryData[]) => void) => subscribe('notes:updated', listener),
}

contextBridge.exposeInMainWorld('lanSync', api)

declare global {
  interface Window {
    lanSync: typeof api
  }
}
