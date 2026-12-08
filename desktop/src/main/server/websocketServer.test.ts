import { createServer } from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import WebSocket from 'ws'
import { afterEach, describe, expect, it } from 'vitest'
import { createNotesDatabase, type Category, type Note } from '../database/database'
import { buildNotesSyncResult } from '../sync/syncService'
import { createWebSocketServer } from './websocketServer'

const tempDirs: string[] = []

const noEvents = {
  onServerStatus: () => undefined,
  onConnectionStatus: () => undefined,
  onNetworkAddresses: () => undefined,
  onNotesChanged: () => undefined,
}

function nextMessage(socket: WebSocket, type: string) {
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${type}.`)), 3_000)
    const onMessage = (raw: WebSocket.RawData) => {
      const message = JSON.parse(raw.toString()) as Record<string, unknown>
      if (message.type !== type) return
      clearTimeout(timer)
      socket.off('message', onMessage)
      resolve(message)
    }
    socket.on('message', onMessage)
  })
}

async function pairAndAuthenticate(socket: WebSocket, server: ReturnType<typeof createWebSocketServer>) {
  const pairing = server.generatePairingCode()
  const pairingResultPromise = nextMessage(socket, 'pair_result')
  socket.send(JSON.stringify({
    type: 'pair',
    id: 'pair-request',
    payload: { deviceName: 'test phone', code: pairing.code },
  }))
  const pairingResult = await pairingResultPromise
  const pairingPayload = pairingResult.payload as Record<string, unknown>

  const helloResultPromise = nextMessage(socket, 'hello')
  socket.send(JSON.stringify({
    type: 'hello',
    id: 'hello-request',
    payload: {
      app: 'android',
      protocolVersion: 3,
      deviceName: 'test phone',
      token: pairingPayload.token,
    },
  }))
  await helloResultPromise
}

afterEach(() => {
  for (const directory of tempDirs.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true })
  }
})

describe('websocket server', () => {
  it('rejects a device without a stored pairing credential', async () => {
    const userDataDir = path.join(os.tmpdir(), `lan-sync-unpaired-${Date.now()}-${Math.random().toString(16).slice(2)}`)
    tempDirs.push(userDataDir)
    const database = createNotesDatabase({ userDataDir })
    const httpServer = createServer()
    const server = createWebSocketServer(httpServer, database, noEvents)
    const port = await server.start(0)
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`)

    try {
      await new Promise<void>((resolve, reject) => {
        socket.once('open', resolve)
        socket.once('error', reject)
      })
      const errorPromise = nextMessage(socket, 'error')
      socket.send(JSON.stringify({
        type: 'hello',
        id: 'unpaired-hello',
        payload: {
          app: 'android',
          protocolVersion: 3,
          deviceName: 'unpaired phone',
          token: 'not-a-paired-credential',
        },
      }))
      const response = await errorPromise
      expect((response.payload as Record<string, unknown>).code).toBe('unauthorized')
    } finally {
      socket.terminate()
      await server.close()
      await new Promise<void>((resolve, reject) => {
        if (!httpServer.listening) {
          resolve()
          return
        }
        httpServer.close((error) => error ? reject(error) : resolve())
      })
      database.close()
    }
  })

  it('reports a clear message when no paired Android is connected', async () => {
    const userDataDir = path.join(os.tmpdir(), `lan-sync-offline-${Date.now()}-${Math.random().toString(16).slice(2)}`)
    tempDirs.push(userDataDir)
    const database = createNotesDatabase({ userDataDir })
    const httpServer = createServer()
    const server = createWebSocketServer(httpServer, database, noEvents)

    try {
      await server.start(0)
      await expect(server.syncNotes()).resolves.toEqual({
        success: false,
        message: 'Android desconectado. Sincronize novamente quando conectar.',
      })
    } finally {
      await server.close()
      await new Promise<void>((resolve, reject) => {
        if (!httpServer.listening) {
          resolve()
          return
        }
        httpServer.close((error) => error ? reject(error) : resolve())
      })
      database.close()
    }
  })

  it('pairs a device and merges its notes and categories only after the sync result arrives (desktop-initiated)', async () => {
    const userDataDir = path.join(os.tmpdir(), `lan-sync-server-${Date.now()}-${Math.random().toString(16).slice(2)}`)
    tempDirs.push(userDataDir)
    const database = createNotesDatabase({ userDataDir })
    database.createNote({ title: 'Nota do PC', description: 'conteúdo', imageData: null, categoryId: null })

    const httpServer = createServer()
    const statuses: string[] = []
    const server = createWebSocketServer(httpServer, database, { ...noEvents, onServerStatus: (status) => statuses.push(status) })

    const port = await server.start(0)
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`)
    try {
      await new Promise<void>((resolve, reject) => {
        socket.once('open', resolve)
        socket.once('error', reject)
      })
      await pairAndAuthenticate(socket, server)

      const syncResultPromise = server.syncNotes()
      const syncMessage = await nextMessage(socket, 'notes_sync')
      const syncId = syncMessage.id as string
      const syncPayload = syncMessage.payload as { notes: Note[]; categories: Category[] }
      expect(syncPayload.notes).toHaveLength(1)
      expect(syncPayload.notes[0].title).toBe('Nota do PC')
      expect(syncPayload.categories).toHaveLength(0)

      const androidOnlyNote: Note = {
        id: 'android-note',
        title: 'Nota do Android',
        description: 'criada no celular',
        imageData: null,
        categoryId: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        version: 1,
        deleted: false,
      }
      const androidOnlyCategory: Category = {
        id: 'android-category',
        name: 'Pessoal',
        icon: 'heart',
        imageData: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        version: 1,
        deleted: false,
      }
      socket.send(JSON.stringify(buildNotesSyncResult(
        { notes: [...syncPayload.notes, androidOnlyNote], categories: [androidOnlyCategory] },
        syncId,
      )))

      const syncResult = await syncResultPromise
      expect(syncResult.success).toBe(true)
      expect(database.listNotes().map((note) => note.title).sort()).toEqual(['Nota do Android', 'Nota do PC'])
      expect(database.listCategories().map((category) => category.name)).toEqual(['Pessoal'])
      expect(statuses).toContain('online')
    } finally {
      socket.terminate()
      await server.close()
      await new Promise<void>((resolve, reject) => {
        if (!httpServer.listening) {
          resolve()
          return
        }
        httpServer.close((error) => error ? reject(error) : resolve())
      })
      database.close()
    }
  })

  it('accepts a notes_sync initiated by the paired Android and merges it immediately', async () => {
    const userDataDir = path.join(os.tmpdir(), `lan-sync-android-initiated-${Date.now()}-${Math.random().toString(16).slice(2)}`)
    tempDirs.push(userDataDir)
    const database = createNotesDatabase({ userDataDir })
    database.createNote({ title: 'Nota do PC', description: 'conteúdo', imageData: null, categoryId: null })

    const httpServer = createServer()
    const changedNotes: Note[][] = []
    const server = createWebSocketServer(httpServer, database, { ...noEvents, onNotesChanged: (notes) => changedNotes.push(notes) })

    const port = await server.start(0)
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`)
    try {
      await new Promise<void>((resolve, reject) => {
        socket.once('open', resolve)
        socket.once('error', reject)
      })
      await pairAndAuthenticate(socket, server)

      const androidOnlyNote: Note = {
        id: 'android-note',
        title: 'Nota do Android',
        description: 'criada no celular',
        imageData: null,
        categoryId: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        version: 1,
        deleted: false,
      }

      const resultPromise = nextMessage(socket, 'notes_sync_result')
      socket.send(JSON.stringify({
        type: 'notes_sync',
        id: 'android-initiated-sync',
        payload: { notes: [androidOnlyNote], categories: [] },
      }))
      const result = await resultPromise
      const resultPayload = result.payload as { notes: Note[]; categories: Category[] }

      expect(resultPayload.notes.map((note) => note.title).sort()).toEqual(['Nota do Android', 'Nota do PC'])
      expect(database.listNotes().map((note) => note.title).sort()).toEqual(['Nota do Android', 'Nota do PC'])
      expect(changedNotes).toHaveLength(1)
    } finally {
      socket.terminate()
      await server.close()
      await new Promise<void>((resolve, reject) => {
        if (!httpServer.listening) {
          resolve()
          return
        }
        httpServer.close((error) => error ? reject(error) : resolve())
      })
      database.close()
    }
  })
})
