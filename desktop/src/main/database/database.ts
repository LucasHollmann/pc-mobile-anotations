import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import Database from 'better-sqlite3'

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

export type Note = {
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

export type Category = {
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

export type DatabaseOptions = {
  userDataDir?: string
}

type NoteRow = {
  id: string
  title: string
  description: string
  imageData: string | null
  categoryId: string | null
  createdAt: string
  updatedAt: string
  version: number
  deleted: number
}

type CategoryRow = {
  id: string
  name: string
  icon: string
  imageData: string | null
  createdAt: string
  updatedAt: string
  version: number
  deleted: number
}

function toNote(row: NoteRow): Note {
  return { ...row, deleted: row.deleted === 1 }
}

function toCategory(row: CategoryRow): Category {
  return { ...row, icon: row.icon as CategoryIcon, deleted: row.deleted === 1 }
}

function isRemoteNewer(local: { updatedAt: string; version: number }, remote: { updatedAt: string; version: number }): boolean {
  if (remote.updatedAt !== local.updatedAt) {
    return remote.updatedAt > local.updatedAt
  }
  return remote.version > local.version
}

export function isRemoteNoteNewer(local: Note, remote: Note): boolean {
  return isRemoteNewer(local, remote)
}

export function createNotesDatabase({ userDataDir = path.join(os.homedir(), '.lan-sync-counter') }: DatabaseOptions = {}) {
  fs.mkdirSync(userDataDir, { recursive: true })

  const databaseFile = path.join(userDataDir, 'lan-sync-counter.db')
  const db = new Database(databaseFile)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')

  // Earlier prototype versions of this database stored a single synced counter.
  db.exec('DROP TABLE IF EXISTS counter;')
  db.exec('DROP TABLE IF EXISTS sync_outbox;')

  db.exec(`
    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      image_data TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      icon TEXT NOT NULL,
      image_data TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1))
    );

    CREATE TABLE IF NOT EXISTS paired_devices (
      device_id TEXT PRIMARY KEY,
      device_name TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );
  `)

  // Notes created before categories existed need this column added in place.
  const noteColumns = db.prepare('PRAGMA table_info(notes)').all() as Array<{ name: string }>
  if (!noteColumns.some((column) => column.name === 'category_id')) {
    db.exec('ALTER TABLE notes ADD COLUMN category_id TEXT')
  }

  // Categories created before category images existed need this column added in place.
  const categoryColumns = db.prepare('PRAGMA table_info(categories)').all() as Array<{ name: string }>
  if (!categoryColumns.some((column) => column.name === 'image_data')) {
    db.exec('ALTER TABLE categories ADD COLUMN image_data TEXT')
  }

  const noteSelectColumns = `
    id,
    title,
    description,
    image_data AS imageData,
    category_id AS categoryId,
    created_at AS createdAt,
    updated_at AS updatedAt,
    version,
    deleted
  `
  const categorySelectColumns = `
    id,
    name,
    icon,
    image_data AS imageData,
    created_at AS createdAt,
    updated_at AS updatedAt,
    version,
    deleted
  `

  const getNoteByIdStatement = db.prepare(`SELECT ${noteSelectColumns} FROM notes WHERE id = ?`)
  const listActiveNotesStatement = db.prepare(`SELECT ${noteSelectColumns} FROM notes WHERE deleted = 0 ORDER BY updated_at DESC`)
  const listAllNotesStatement = db.prepare(`SELECT ${noteSelectColumns} FROM notes ORDER BY updated_at DESC`)
  const upsertNoteStatement = db.prepare(`
    INSERT INTO notes (id, title, description, image_data, category_id, created_at, updated_at, version, deleted)
    VALUES (@id, @title, @description, @imageData, @categoryId, @createdAt, @updatedAt, @version, @deleted)
    ON CONFLICT (id) DO UPDATE SET
      title = excluded.title,
      description = excluded.description,
      image_data = excluded.image_data,
      category_id = excluded.category_id,
      created_at = excluded.created_at,
      updated_at = excluded.updated_at,
      version = excluded.version,
      deleted = excluded.deleted
  `)

  const getCategoryByIdStatement = db.prepare(`SELECT ${categorySelectColumns} FROM categories WHERE id = ?`)
  const listActiveCategoriesStatement = db.prepare(`SELECT ${categorySelectColumns} FROM categories WHERE deleted = 0 ORDER BY name ASC`)
  const listAllCategoriesStatement = db.prepare(`SELECT ${categorySelectColumns} FROM categories ORDER BY name ASC`)
  const upsertCategoryStatement = db.prepare(`
    INSERT INTO categories (id, name, icon, image_data, created_at, updated_at, version, deleted)
    VALUES (@id, @name, @icon, @imageData, @createdAt, @updatedAt, @version, @deleted)
    ON CONFLICT (id) DO UPDATE SET
      name = excluded.name,
      icon = excluded.icon,
      image_data = excluded.image_data,
      created_at = excluded.created_at,
      updated_at = excluded.updated_at,
      version = excluded.version,
      deleted = excluded.deleted
  `)
  const clearNotesCategoryStatement = db.prepare(`
    UPDATE notes SET category_id = NULL, updated_at = @updatedAt, version = version + 1
    WHERE category_id = @categoryId AND deleted = 0
  `)

  function getNoteById(id: string): Note | undefined {
    const row = getNoteByIdStatement.get(id) as NoteRow | undefined
    return row ? toNote(row) : undefined
  }

  function saveNote(note: Note) {
    upsertNoteStatement.run({
      id: note.id,
      title: note.title,
      description: note.description,
      imageData: note.imageData,
      categoryId: note.categoryId,
      createdAt: note.createdAt,
      updatedAt: note.updatedAt,
      version: note.version,
      deleted: note.deleted ? 1 : 0,
    })
  }

  function getCategoryById(id: string): Category | undefined {
    const row = getCategoryByIdStatement.get(id) as CategoryRow | undefined
    return row ? toCategory(row) : undefined
  }

  function saveCategory(category: Category) {
    upsertCategoryStatement.run({
      id: category.id,
      name: category.name,
      icon: category.icon,
      imageData: category.imageData,
      createdAt: category.createdAt,
      updatedAt: category.updatedAt,
      version: category.version,
      deleted: category.deleted ? 1 : 0,
    })
  }

  return {
    db,
    listNotes(): Note[] {
      return (listActiveNotesStatement.all() as NoteRow[]).map(toNote)
    },
    getFullNoteSnapshot(): Note[] {
      return (listAllNotesStatement.all() as NoteRow[]).map(toNote)
    },
    getNote(id: string): Note | undefined {
      return getNoteById(id)
    },
    createNote(input: NoteInput): Note {
      if (!input.title.trim()) {
        throw new TypeError('Note title must not be empty.')
      }
      const now = new Date().toISOString()
      const note: Note = {
        id: randomUUID(),
        title: input.title,
        description: input.description,
        imageData: input.imageData,
        categoryId: input.categoryId,
        createdAt: now,
        updatedAt: now,
        version: 1,
        deleted: false,
      }
      saveNote(note)
      return note
    },
    updateNote(id: string, input: NoteInput): Note {
      const current = getNoteById(id)
      if (!current || current.deleted) {
        throw new Error('Note not found.')
      }
      if (!input.title.trim()) {
        throw new TypeError('Note title must not be empty.')
      }
      const updated: Note = {
        ...current,
        title: input.title,
        description: input.description,
        imageData: input.imageData,
        categoryId: input.categoryId,
        updatedAt: new Date().toISOString(),
        version: current.version + 1,
      }
      saveNote(updated)
      return updated
    },
    deleteNote(id: string): void {
      const current = getNoteById(id)
      if (!current || current.deleted) {
        throw new Error('Note not found.')
      }
      const tombstone: Note = {
        id: current.id,
        title: '',
        description: '',
        imageData: null,
        categoryId: null,
        createdAt: current.createdAt,
        updatedAt: new Date().toISOString(),
        version: current.version + 1,
        deleted: true,
      }
      saveNote(tombstone)
    },
    mergeRemoteNotes(remoteNotes: Note[]): void {
      db.transaction(() => {
        for (const remote of remoteNotes) {
          const local = getNoteById(remote.id)
          if (!local || isRemoteNewer(local, remote)) {
            saveNote(remote)
          }
        }
      })()
    },
    listCategories(): Category[] {
      return (listActiveCategoriesStatement.all() as CategoryRow[]).map(toCategory)
    },
    getFullCategorySnapshot(): Category[] {
      return (listAllCategoriesStatement.all() as CategoryRow[]).map(toCategory)
    },
    getCategory(id: string): Category | undefined {
      return getCategoryById(id)
    },
    createCategory(input: CategoryInput): Category {
      if (!input.name.trim()) {
        throw new TypeError('Category name must not be empty.')
      }
      const now = new Date().toISOString()
      const category: Category = {
        id: randomUUID(),
        name: input.name,
        icon: input.icon,
        imageData: input.imageData,
        createdAt: now,
        updatedAt: now,
        version: 1,
        deleted: false,
      }
      saveCategory(category)
      return category
    },
    updateCategory(id: string, input: CategoryInput): Category {
      const current = getCategoryById(id)
      if (!current || current.deleted) {
        throw new Error('Category not found.')
      }
      if (!input.name.trim()) {
        throw new TypeError('Category name must not be empty.')
      }
      const updated: Category = {
        ...current,
        name: input.name,
        icon: input.icon,
        imageData: input.imageData,
        updatedAt: new Date().toISOString(),
        version: current.version + 1,
      }
      saveCategory(updated)
      return updated
    },
    deleteCategory(id: string): void {
      const current = getCategoryById(id)
      if (!current || current.deleted) {
        throw new Error('Category not found.')
      }
      const now = new Date().toISOString()
      db.transaction(() => {
        const tombstone: Category = {
          id: current.id,
          name: '',
          icon: current.icon,
          imageData: null,
          createdAt: current.createdAt,
          updatedAt: now,
          version: current.version + 1,
          deleted: true,
        }
        saveCategory(tombstone)
        clearNotesCategoryStatement.run({ categoryId: id, updatedAt: now })
      })()
    },
    mergeRemoteCategories(remoteCategories: Category[]): void {
      db.transaction(() => {
        for (const remote of remoteCategories) {
          const local = getCategoryById(remote.id)
          if (!local || isRemoteNewer(local, remote)) {
            saveCategory(remote)
          }
        }
      })()
    },
    savePairedDevice(deviceId: string, deviceName: string, tokenHash: string) {
      db.prepare(`
        INSERT INTO paired_devices (device_id, device_name, token_hash, created_at)
        VALUES (?, ?, ?, ?)
      `).run(deviceId, deviceName, tokenHash, new Date().toISOString())
      return this.getPairedDeviceByTokenHash(tokenHash)
    },
    getPairedDeviceByTokenHash(tokenHash: string) {
      return db.prepare(
        'SELECT device_id AS deviceId, device_name AS deviceName FROM paired_devices WHERE token_hash = ?',
      ).get(tokenHash) as { deviceId: string; deviceName: string } | undefined
    },
    close() {
      db.close()
    },
  }
}
