package com.example.lansynccounter.data

import androidx.room.withTransaction
import kotlinx.coroutines.flow.Flow
import java.time.Instant
import java.util.UUID

class CategoryRepository(private val database: NoteDatabase) {
    private val dao = database.categoryDao()
    private val noteDao = database.noteDao()

    fun observeCategories(): Flow<List<CategoryEntity>> = dao.observeCategories()

    suspend fun createCategory(name: String, icon: String, imageData: String?): CategoryEntity {
        val now = Instant.now().toString()
        val category = CategoryEntity(
            id = UUID.randomUUID().toString(),
            name = name,
            icon = icon,
            imageData = imageData,
            createdAt = now,
            updatedAt = now,
            version = 1L,
            deleted = false,
        )
        dao.upsert(category)
        return category
    }

    suspend fun updateCategory(id: String, name: String, icon: String, imageData: String?): CategoryEntity {
        val current = dao.getById(id) ?: throw IllegalStateException("Category not found.")
        val updated = current.copy(
            name = name,
            icon = icon,
            imageData = imageData,
            updatedAt = Instant.now().toString(),
            version = current.version + 1L,
        )
        dao.upsert(updated)
        return updated
    }

    suspend fun deleteCategory(id: String) {
        val current = dao.getById(id) ?: return
        database.withTransaction {
            val now = Instant.now().toString()
            dao.upsert(
                current.copy(
                    name = "",
                    imageData = null,
                    updatedAt = now,
                    version = current.version + 1L,
                    deleted = true,
                ),
            )
            noteDao.clearCategory(id, now)
        }
    }

    suspend fun getFullSnapshot(): List<CategoryEntity> = dao.getAllForSync()

    suspend fun mergeRemoteCategories(remoteCategories: List<CategoryEntity>) {
        database.withTransaction {
            for (remote in remoteCategories) {
                val local = dao.getById(remote.id)
                if (local == null || isRemoteNewer(local, remote)) {
                    dao.upsert(remote)
                }
            }
        }
    }
}

private fun isRemoteNewer(local: CategoryEntity, remote: CategoryEntity): Boolean {
    if (remote.updatedAt != local.updatedAt) return remote.updatedAt > local.updatedAt
    return remote.version > local.version
}
