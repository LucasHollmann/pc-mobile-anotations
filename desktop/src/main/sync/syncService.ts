import { CATEGORY_ICONS, type Category, type Note } from '../database/database'

export type { Note as NoteDto, Category as CategoryDto } from '../database/database'

export const MAX_ITEMS_PER_SYNC = 2000
export const MAX_TITLE_LENGTH = 200
export const MAX_DESCRIPTION_LENGTH = 20_000
export const MAX_IMAGE_DATA_LENGTH = 700_000
export const MAX_CATEGORY_NAME_LENGTH = 80

export type SyncPayload = {
  notes: Note[]
  categories: Category[]
}

export type NotesSyncEnvelope = {
  type: 'notes_sync'
  id: string
  payload: SyncPayload
}

export type NotesSyncResultEnvelope = {
  type: 'notes_sync_result'
  id: string
  payload: SyncPayload
}

function randomOperationId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

export function buildNotesSyncMessage(payload: SyncPayload, operationId?: string): NotesSyncEnvelope {
  return {
    type: 'notes_sync',
    id: operationId ?? randomOperationId('notes-sync'),
    payload,
  }
}

export function buildNotesSyncResult(payload: SyncPayload, operationId: string): NotesSyncResultEnvelope {
  return {
    type: 'notes_sync_result',
    id: operationId,
    payload,
  }
}

export function isValidNoteDto(value: unknown): value is Note {
  if (!value || typeof value !== 'object') return false

  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.id === 'string' && candidate.id.length > 0 && candidate.id.length <= 128 &&
    typeof candidate.title === 'string' && candidate.title.length <= MAX_TITLE_LENGTH &&
    typeof candidate.description === 'string' && candidate.description.length <= MAX_DESCRIPTION_LENGTH &&
    (candidate.imageData === null ||
      (typeof candidate.imageData === 'string' && candidate.imageData.length <= MAX_IMAGE_DATA_LENGTH)) &&
    (candidate.categoryId === null ||
      (typeof candidate.categoryId === 'string' && candidate.categoryId.length > 0 && candidate.categoryId.length <= 128)) &&
    typeof candidate.createdAt === 'string' && candidate.createdAt.length > 0 && Number.isFinite(Date.parse(candidate.createdAt)) &&
    typeof candidate.updatedAt === 'string' && candidate.updatedAt.length > 0 && Number.isFinite(Date.parse(candidate.updatedAt)) &&
    typeof candidate.version === 'number' && Number.isSafeInteger(candidate.version) && candidate.version >= 1 &&
    typeof candidate.deleted === 'boolean'
  )
}

export function isValidCategoryDto(value: unknown): value is Category {
  if (!value || typeof value !== 'object') return false

  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.id === 'string' && candidate.id.length > 0 && candidate.id.length <= 128 &&
    typeof candidate.name === 'string' && candidate.name.length <= MAX_CATEGORY_NAME_LENGTH &&
    typeof candidate.icon === 'string' && (CATEGORY_ICONS as readonly string[]).includes(candidate.icon) &&
    (candidate.imageData === null ||
      (typeof candidate.imageData === 'string' && candidate.imageData.length <= MAX_IMAGE_DATA_LENGTH)) &&
    typeof candidate.createdAt === 'string' && candidate.createdAt.length > 0 && Number.isFinite(Date.parse(candidate.createdAt)) &&
    typeof candidate.updatedAt === 'string' && candidate.updatedAt.length > 0 && Number.isFinite(Date.parse(candidate.updatedAt)) &&
    typeof candidate.version === 'number' && Number.isSafeInteger(candidate.version) && candidate.version >= 1 &&
    typeof candidate.deleted === 'boolean'
  )
}

function isValidSyncPayload(payload: unknown): payload is SyncPayload {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false

  const candidate = payload as Record<string, unknown>
  return (
    Array.isArray(candidate.notes) &&
    candidate.notes.length <= MAX_ITEMS_PER_SYNC &&
    candidate.notes.every(isValidNoteDto) &&
    Array.isArray(candidate.categories) &&
    candidate.categories.length <= MAX_ITEMS_PER_SYNC &&
    candidate.categories.every(isValidCategoryDto)
  )
}

export function validateNotesSyncMessage(message: unknown): message is NotesSyncEnvelope {
  if (!message || typeof message !== 'object') return false

  const candidate = message as Record<string, unknown>
  if (candidate.type !== 'notes_sync') return false
  if (typeof candidate.id !== 'string' || candidate.id.length === 0 || candidate.id.length > 128) return false
  return isValidSyncPayload(candidate.payload)
}

export function validateNotesSyncResult(message: unknown): message is NotesSyncResultEnvelope {
  if (!message || typeof message !== 'object') return false

  const candidate = message as Record<string, unknown>
  if (candidate.type !== 'notes_sync_result') return false
  if (typeof candidate.id !== 'string' || candidate.id.length === 0 || candidate.id.length > 128) return false
  return isValidSyncPayload(candidate.payload)
}
