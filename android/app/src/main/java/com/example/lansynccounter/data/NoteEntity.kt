package com.example.lansynccounter.data

import androidx.room.Entity
import androidx.room.PrimaryKey

@Entity(tableName = "notes")
data class NoteEntity(
    @PrimaryKey val id: String,
    val title: String,
    val description: String,
    val imageData: String?,
    val categoryId: String?,
    val createdAt: String,
    val updatedAt: String,
    val version: Long,
    val deleted: Boolean,
)
