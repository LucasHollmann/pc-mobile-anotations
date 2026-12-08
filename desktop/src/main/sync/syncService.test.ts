import { describe, expect, it } from 'vitest'

import {
  buildNotesSyncMessage,
  buildNotesSyncResult,
  isValidCategoryDto,
  isValidNoteDto,
  validateNotesSyncMessage,
  validateNotesSyncResult,
} from './syncService'

const sampleNote = {
  id: 'note-1',
  title: 'Título',
  description: '# Markdown',
  imageData: null,
  categoryId: null,
  createdAt: '2026-10-12T00:00:00.000Z',
  updatedAt: '2026-10-12T00:00:00.000Z',
  version: 1,
  deleted: false,
}

const sampleCategory = {
  id: 'category-1',
  name: 'Trabalho',
  icon: 'briefcase',
  imageData: null,
  createdAt: '2026-10-12T00:00:00.000Z',
  updatedAt: '2026-10-12T00:00:00.000Z',
  version: 1,
  deleted: false,
} as const

describe('syncService', () => {
  it('validates a well-formed note', () => {
    expect(isValidNoteDto(sampleNote)).toBe(true)
    expect(isValidNoteDto({ ...sampleNote, categoryId: 'category-1' })).toBe(true)
  })

  it('rejects a note with fields outside the protocol limits', () => {
    expect(isValidNoteDto({ ...sampleNote, title: 'x'.repeat(201) })).toBe(false)
    expect(isValidNoteDto({ ...sampleNote, description: 'x'.repeat(20_001) })).toBe(false)
    expect(isValidNoteDto({ ...sampleNote, imageData: 'x'.repeat(700_001) })).toBe(false)
    expect(isValidNoteDto({ ...sampleNote, categoryId: '' })).toBe(false)
    expect(isValidNoteDto({ ...sampleNote, version: 0 })).toBe(false)
    expect(isValidNoteDto({ ...sampleNote, updatedAt: 'not-a-date' })).toBe(false)
    expect(isValidNoteDto({ ...sampleNote, deleted: 'false' })).toBe(false)
  })

  it('validates a well-formed category and rejects an unknown icon', () => {
    expect(isValidCategoryDto(sampleCategory)).toBe(true)
    expect(isValidCategoryDto({ ...sampleCategory, icon: 'not-a-real-icon' })).toBe(false)
    expect(isValidCategoryDto({ ...sampleCategory, name: 'x'.repeat(81) })).toBe(false)
  })

  it('builds and validates a notes_sync envelope carrying notes and categories', () => {
    const message = buildNotesSyncMessage({ notes: [sampleNote], categories: [sampleCategory] }, 'op-1')

    expect(message.type).toBe('notes_sync')
    expect(message.id).toBe('op-1')
    expect(validateNotesSyncMessage(message)).toBe(true)
    expect(validateNotesSyncMessage({ ...message, payload: { notes: [{ ...sampleNote, title: 123 }], categories: [] } })).toBe(false)
    expect(validateNotesSyncMessage({ ...message, payload: { notes: [], categories: [{ ...sampleCategory, icon: 'nope' }] } })).toBe(false)
  })

  it('builds and validates a notes_sync_result envelope', () => {
    const result = buildNotesSyncResult({ notes: [sampleNote], categories: [sampleCategory] }, 'op-1')

    expect(result.type).toBe('notes_sync_result')
    expect(result.id).toBe('op-1')
    expect(validateNotesSyncResult(result)).toBe(true)
    expect(validateNotesSyncResult({ ...result, payload: { notes: 'not-an-array', categories: [] } })).toBe(false)
  })
})
