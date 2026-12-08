package com.example.lansynccounter.data

import androidx.room.withTransaction
import kotlinx.coroutines.flow.Flow
import java.time.Instant
import java.util.UUID

class NoteRepository(private val database: NoteDatabase) {
    private val dao = database.noteDao()

    fun observeNotes(): Flow<List<NoteEntity>> = dao.observeNotes()

    suspend fun createNote(title: String, description: String, imageData: String?, categoryId: String?): NoteEntity {
        val now = Instant.now().toString()
        val note = NoteEntity(
            id = UUID.randomUUID().toString(),
            title = title,
            description = description,
            imageData = imageData,
            categoryId = categoryId,
            createdAt = now,
            updatedAt = now,
            version = 1L,
            deleted = false,
        )
        dao.upsert(note)
        return note
    }

    suspend fun updateNote(
        id: String,
        title: String,
        description: String,
        imageData: String?,
        categoryId: String?,
    ): NoteEntity {
        val current = dao.getById(id) ?: throw IllegalStateException("Note not found.")
        val updated = current.copy(
            title = title,
            description = description,
            imageData = imageData,
            categoryId = categoryId,
            updatedAt = Instant.now().toString(),
            version = current.version + 1L,
        )
        dao.upsert(updated)
        return updated
    }

    suspend fun deleteNote(id: String) {
        val current = dao.getById(id) ?: return
        dao.upsert(
            current.copy(
                title = "",
                description = "",
                imageData = null,
                updatedAt = Instant.now().toString(),
                version = current.version + 1L,
                deleted = true,
            ),
        )
    }

    suspend fun getFullSnapshot(): List<NoteEntity> = dao.getAllForSync()

    suspend fun mergeRemoteNotes(remoteNotes: List<NoteEntity>) {
        database.withTransaction {
            for (remote in remoteNotes) {
                val local = dao.getById(remote.id)
                if (local == null || isRemoteNewer(local, remote)) {
                    dao.upsert(remote)
                }
            }
        }
    }
}

private fun isRemoteNewer(local: NoteEntity, remote: NoteEntity): Boolean {
    if (remote.updatedAt != local.updatedAt) return remote.updatedAt > local.updatedAt
    return remote.version > local.version
}
