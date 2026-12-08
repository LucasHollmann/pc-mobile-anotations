package com.example.lansynccounter.data

import androidx.room.Entity
import androidx.room.PrimaryKey

val CATEGORY_ICONS = listOf(
    "folder",
    "star",
    "heart",
    "home",
    "briefcase",
    "book",
    "tag",
    "lightbulb",
    "cart",
    "calendar",
)

@Entity(tableName = "categories")
data class CategoryEntity(
    @PrimaryKey val id: String,
    val name: String,
    val icon: String,
    val imageData: String?,
    val createdAt: String,
    val updatedAt: String,
    val version: Long,
    val deleted: Boolean,
)
