import { afterEach, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { createNotesDatabase } from './database'

describe('createNotesDatabase', () => {
  const tempDirs: string[] = []

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  function newUserDataDir() {
    const dir = path.join(os.tmpdir(), `lan-sync-notes-${Date.now()}-${Math.random().toString(16).slice(2)}`)
    tempDirs.push(dir)
    return dir
  }

  it('creates a note and persists it across reopen', () => {
    const userDataDir = newUserDataDir()
    const db = createNotesDatabase({ userDataDir })

    const note = db.createNote({ title: 'Primeira nota', description: '# Olá', imageData: null, categoryId: null })
    expect(note.version).toBe(1)
    expect(note.deleted).toBe(false)
    expect(note.categoryId).toBeNull()
    expect(db.listNotes()).toHaveLength(1)
    db.close()

    const reopened = createNotesDatabase({ userDataDir })
    const notes = reopened.listNotes()
    expect(notes).toHaveLength(1)
    expect(notes[0].title).toBe('Primeira nota')
    reopened.close()
  })

  it('rejects creating or updating a note with an empty title', () => {
    const db = createNotesDatabase({ userDataDir: newUserDataDir() })

    expect(() => db.createNote({ title: '   ', description: '', imageData: null, categoryId: null })).toThrow(TypeError)

    const note = db.createNote({ title: 'A', description: '', imageData: null, categoryId: null })
    expect(() => db.updateNote(note.id, { title: '', description: '', imageData: null, categoryId: null })).toThrow(TypeError)

    db.close()
  })

  it('updates a note and bumps its version', () => {
    const db = createNotesDatabase({ userDataDir: newUserDataDir() })
    const note = db.createNote({ title: 'A', description: 'a', imageData: null, categoryId: null })

    const updated = db.updateNote(note.id, { title: 'B', description: 'b', imageData: 'data:image/jpeg;base64,AAAA', categoryId: null })
    expect(updated.version).toBe(2)
    expect(updated.title).toBe('B')
    expect(updated.imageData).toBe('data:image/jpeg;base64,AAAA')
    expect(db.listNotes()).toHaveLength(1)

    db.close()
  })

  it('deletes a note as a tombstone hidden from listNotes but kept in the full snapshot', () => {
    const db = createNotesDatabase({ userDataDir: newUserDataDir() })
    const note = db.createNote({ title: 'A', description: 'a', imageData: 'data:image/jpeg;base64,AAAA', categoryId: null })

    db.deleteNote(note.id)

    expect(db.listNotes()).toHaveLength(0)
    const snapshot = db.getFullNoteSnapshot()
    expect(snapshot).toHaveLength(1)
    expect(snapshot[0].deleted).toBe(true)
    expect(snapshot[0].title).toBe('')
    expect(snapshot[0].imageData).toBeNull()
    expect(snapshot[0].version).toBe(2)

    db.close()
  })

  it('merges a remote note only when it is newer than the local one', () => {
    const db = createNotesDatabase({ userDataDir: newUserDataDir() })
    const local = db.createNote({ title: 'Local', description: 'local', imageData: null, categoryId: null })

    db.mergeRemoteNotes([{
      ...local,
      title: 'Remoto mais antigo',
      updatedAt: new Date(Date.parse(local.updatedAt) - 10_000).toISOString(),
    }])
    expect(db.getNote(local.id)?.title).toBe('Local')

    db.mergeRemoteNotes([{
      ...local,
      title: 'Remoto mais novo',
      updatedAt: new Date(Date.parse(local.updatedAt) + 10_000).toISOString(),
      version: local.version + 1,
    }])
    expect(db.getNote(local.id)?.title).toBe('Remoto mais novo')

    db.close()
  })

  it('breaks an updatedAt tie using the higher version', () => {
    const db = createNotesDatabase({ userDataDir: newUserDataDir() })
    const local = db.createNote({ title: 'Local', description: 'local', imageData: null, categoryId: null })

    db.mergeRemoteNotes([{ ...local, title: 'Mesmo instante, versão maior', version: local.version + 1 }])
    expect(db.getNote(local.id)?.title).toBe('Mesmo instante, versão maior')

    db.close()
  })

  it('adds a brand-new remote note that does not exist locally', () => {
    const db = createNotesDatabase({ userDataDir: newUserDataDir() })

    db.mergeRemoteNotes([{
      id: 'remote-id',
      title: 'Veio do Android',
      description: 'oi',
      imageData: null,
      categoryId: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      version: 1,
      deleted: false,
    }])

    expect(db.listNotes().map((n) => n.title)).toContain('Veio do Android')

    db.close()
  })

  it('creates a category with an image, assigns it to a note, and lists it', () => {
    const db = createNotesDatabase({ userDataDir: newUserDataDir() })

    const category = db.createCategory({ name: 'Trabalho', icon: 'briefcase', imageData: 'data:image/jpeg;base64,xyz' })
    expect(category.version).toBe(1)
    expect(category.imageData).toBe('data:image/jpeg;base64,xyz')
    expect(db.listCategories()).toHaveLength(1)

    const note = db.createNote({ title: 'Reunião', description: '', imageData: null, categoryId: category.id })
    expect(note.categoryId).toBe(category.id)

    db.close()
  })

  it('deletes a category as a tombstone, clearing its image, and unassigns notes that referenced it', () => {
    const db = createNotesDatabase({ userDataDir: newUserDataDir() })
    const category = db.createCategory({ name: 'Trabalho', icon: 'briefcase', imageData: 'data:image/jpeg;base64,xyz' })
    const note = db.createNote({ title: 'Reunião', description: '', imageData: null, categoryId: category.id })

    db.deleteCategory(category.id)

    expect(db.listCategories()).toHaveLength(0)
    const snapshot = db.getFullCategorySnapshot()
    expect(snapshot).toHaveLength(1)
    expect(snapshot[0].deleted).toBe(true)
    expect(snapshot[0].imageData).toBeNull()

    const reloadedNote = db.getNote(note.id)
    expect(reloadedNote?.categoryId).toBeNull()
    expect(reloadedNote?.version).toBe(2)

    db.close()
  })

  it('merges a remote category only when it is newer than the local one', () => {
    const db = createNotesDatabase({ userDataDir: newUserDataDir() })
    const local = db.createCategory({ name: 'Local', icon: 'star', imageData: null })

    db.mergeRemoteCategories([{
      ...local,
      name: 'Remoto mais antigo',
      updatedAt: new Date(Date.parse(local.updatedAt) - 10_000).toISOString(),
    }])
    expect(db.getCategory(local.id)?.name).toBe('Local')

    db.mergeRemoteCategories([{
      ...local,
      name: 'Remoto mais novo',
      updatedAt: new Date(Date.parse(local.updatedAt) + 10_000).toISOString(),
      version: local.version + 1,
    }])
    expect(db.getCategory(local.id)?.name).toBe('Remoto mais novo')

    db.close()
  })
})
