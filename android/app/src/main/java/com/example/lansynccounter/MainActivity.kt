package com.example.lansynccounter

import android.app.Activity
import android.content.ContentResolver
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Bundle
import android.provider.MediaStore
import android.text.method.LinkMovementMethod
import android.util.Base64
import android.view.WindowManager
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import com.example.lansynccounter.data.CATEGORY_ICONS
import com.example.lansynccounter.data.CategoryEntity
import com.example.lansynccounter.data.CategoryRepository
import com.example.lansynccounter.data.NoteDatabase
import com.example.lansynccounter.data.NoteEntity
import com.example.lansynccounter.data.NoteRepository
import com.example.lansynccounter.sync.LanSyncClient
import io.noties.markwon.AbstractMarkwonPlugin
import io.noties.markwon.Markwon
import io.noties.markwon.core.MarkwonTheme
import io.noties.markwon.linkify.LinkifyPlugin
import kotlinx.coroutines.launch
import java.io.ByteArrayOutputStream

private const val MAX_IMAGE_DIMENSION = 512
private const val JPEG_QUALITY = 80

class MainActivity : ComponentActivity() {
    private lateinit var repository: NoteRepository
    private lateinit var categoryRepository: CategoryRepository
    private lateinit var syncClient: LanSyncClient

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val database = NoteDatabase.getInstance(applicationContext)
        repository = NoteRepository(database)
        categoryRepository = CategoryRepository(database)
        syncClient = LanSyncClient(applicationContext, repository, categoryRepository)

        setContent {
            MaterialTheme {
                Surface(modifier = Modifier.fillMaxSize()) {
                    NotesScreen(repository, categoryRepository, syncClient)
                }
            }
        }
    }

    override fun onDestroy() {
        syncClient.close()
        super.onDestroy()
    }
}

@Composable
private fun KeepScreenOn() {
    val window = (LocalContext.current as? Activity)?.window
    DisposableEffect(window) {
        window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        onDispose {
            window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }
}

private data class EditorState(
    val id: String?,
    val title: String,
    val description: String,
    val imageData: String?,
    val categoryId: String?,
)

private data class CategoryEditorState(
    val id: String?,
    val name: String,
    val icon: String,
    val imageData: String?,
)

private fun iconGlyph(icon: String): String = when (icon) {
    "folder" -> "📁"
    "star" -> "⭐"
    "heart" -> "❤️"
    "home" -> "🏠"
    "briefcase" -> "💼"
    "book" -> "📖"
    "tag" -> "🏷️"
    "lightbulb" -> "💡"
    "cart" -> "🛒"
    "calendar" -> "📅"
    else -> "📁"
}

@Suppress("DEPRECATION")
private fun processPickedImage(contentResolver: ContentResolver, uri: Uri): String? = try {
    val bitmap = MediaStore.Images.Media.getBitmap(contentResolver, uri)
    val scale = minOf(1f, MAX_IMAGE_DIMENSION.toFloat() / maxOf(bitmap.width, bitmap.height))
    val targetWidth = maxOf(1, (bitmap.width * scale).toInt())
    val targetHeight = maxOf(1, (bitmap.height * scale).toInt())
    val scaled = Bitmap.createScaledBitmap(bitmap, targetWidth, targetHeight, true)
    val outputStream = ByteArrayOutputStream()
    scaled.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, outputStream)
    "data:image/jpeg;base64,${Base64.encodeToString(outputStream.toByteArray(), Base64.NO_WRAP)}"
} catch (_: Exception) {
    null
}

private fun decodeThumbnail(dataUrl: String?): ImageBitmap? {
    if (dataUrl == null) return null
    val commaIndex = dataUrl.indexOf(',')
    if (commaIndex == -1) return null
    return try {
        val bytes = Base64.decode(dataUrl.substring(commaIndex + 1), Base64.DEFAULT)
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
    } catch (_: Exception) {
        null
    }
}

@Composable
private fun NotesScreen(
    repository: NoteRepository,
    categoryRepository: CategoryRepository,
    syncClient: LanSyncClient,
) {
    val notes by repository.observeNotes().collectAsState(initial = emptyList())
    val categories by categoryRepository.observeCategories().collectAsState(initial = emptyList())
    val connection by syncClient.status.collectAsState()
    val lastMessage by syncClient.lastMessage.collectAsState()
    val scope = rememberCoroutineScope()
    val context = LocalContext.current

    var address by remember { mutableStateOf("") }
    var port by remember { mutableStateOf("47831") }
    var pairingCode by remember { mutableStateOf("") }
    var activeCategoryId by remember { mutableStateOf<String?>(null) }
    var editorState by remember { mutableStateOf<EditorState?>(null) }
    var viewingNoteId by remember { mutableStateOf<String?>(null) }
    var noteToDelete by remember { mutableStateOf<NoteEntity?>(null) }
    var categoryEditor by remember { mutableStateOf<CategoryEditorState?>(null) }
    var categoryToDelete by remember { mutableStateOf<CategoryEntity?>(null) }

    val imagePicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        val encoded = processPickedImage(context.contentResolver, uri)
        if (encoded != null) {
            editorState = editorState?.copy(imageData = encoded)
        }
    }

    val categoryImagePicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        val encoded = processPickedImage(context.contentResolver, uri)
        if (encoded != null) {
            categoryEditor = categoryEditor?.copy(imageData = encoded)
        }
    }

    val currentEditor = editorState
    val viewingNote = viewingNoteId?.let { id -> notes.find { it.id == id } }

    when {
        currentEditor != null -> {
            EditorScreen(
                state = currentEditor,
                categories = categories,
                onTitleChange = { editorState = currentEditor.copy(title = it) },
                onDescriptionChange = { editorState = currentEditor.copy(description = it) },
                onCategoryChange = { editorState = currentEditor.copy(categoryId = it) },
                onPickImage = { imagePicker.launch("image/*") },
                onRemoveImage = { editorState = currentEditor.copy(imageData = null) },
                onCancel = { editorState = null },
                onSave = {
                    val title = currentEditor.title.trim()
                    if (title.isBlank()) return@EditorScreen
                    scope.launch {
                        val saved = if (currentEditor.id != null) {
                            repository.updateNote(
                                currentEditor.id,
                                title,
                                currentEditor.description,
                                currentEditor.imageData,
                                currentEditor.categoryId,
                            )
                        } else {
                            repository.createNote(
                                title,
                                currentEditor.description,
                                currentEditor.imageData,
                                currentEditor.categoryId,
                            )
                        }
                        editorState = null
                        viewingNoteId = saved.id
                    }
                },
            )
        }

        viewingNote != null -> {
            NoteViewScreen(
                note = viewingNote,
                category = categories.find { it.id == viewingNote.categoryId },
                onBack = { viewingNoteId = null },
                onEdit = {
                    editorState = EditorState(
                        id = viewingNote.id,
                        title = viewingNote.title,
                        description = viewingNote.description,
                        imageData = viewingNote.imageData,
                        categoryId = viewingNote.categoryId,
                    )
                },
                onDelete = { noteToDelete = viewingNote },
            )
        }

        else -> {
            val activeCategory = activeCategoryId?.let { id -> categories.find { it.id == id } }
            val visibleCategories = if (activeCategoryId == null) categories else emptyList()
            val visibleNotes = notes.filter { it.categoryId == activeCategoryId }

            Scaffold(
                floatingActionButton = {
                    FloatingActionButton(onClick = {
                        editorState = EditorState(
                            id = null,
                            title = "",
                            description = "",
                            imageData = null,
                            categoryId = activeCategoryId,
                        )
                    }) {
                        Text("+")
                    }
                },
            ) { padding ->
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(padding)
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Text("Anotações LAN Sync", style = MaterialTheme.typography.headlineSmall)

                    OutlinedTextField(
                        modifier = Modifier.fillMaxWidth(),
                        value = address,
                        onValueChange = { address = it },
                        singleLine = true,
                        label = { Text("IPv4 privado do PC") },
                        placeholder = { Text("192.168.1.10") },
                    )
                    OutlinedTextField(
                        modifier = Modifier.fillMaxWidth(),
                        value = port,
                        onValueChange = { port = it.filter(Char::isDigit).take(5) },
                        singleLine = true,
                        label = { Text("Porta") },
                    )
                    OutlinedTextField(
                        modifier = Modifier.fillMaxWidth(),
                        value = pairingCode,
                        onValueChange = { pairingCode = it.filter(Char::isDigit).take(6) },
                        singleLine = true,
                        label = { Text("Código de pareamento (somente na primeira conexão)") },
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            modifier = Modifier.weight(1f),
                            onClick = {
                                if (connection == "conectado" || connection == "conectando") {
                                    syncClient.disconnect()
                                } else {
                                    val parsedPort = port.toIntOrNull() ?: -1
                                    syncClient.connect(address.trim(), parsedPort, pairingCode)
                                }
                            },
                        ) {
                            Text(if (connection == "conectado" || connection == "conectando") "Desconectar" else "Conectar")
                        }
                        Button(
                            modifier = Modifier.weight(1f),
                            enabled = connection == "conectado",
                            onClick = { scope.launch { syncClient.sync() } },
                        ) {
                            Text("Sincronizar")
                        }
                    }
                    Text("Conexão: $connection", style = MaterialTheme.typography.bodySmall)
                    Text(lastMessage, style = MaterialTheme.typography.bodySmall)

                    HorizontalDivider()

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        if (activeCategory != null) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                TextButton(onClick = { activeCategoryId = null }) { Text("← Voltar") }
                                Text(
                                    "${iconGlyph(activeCategory.icon)} ${activeCategory.name}",
                                    style = MaterialTheme.typography.titleMedium,
                                )
                            }
                        } else {
                            Text("Categorias e anotações", style = MaterialTheme.typography.titleMedium)
                        }
                        OutlinedButton(onClick = {
                            categoryEditor = CategoryEditorState(id = null, name = "", icon = CATEGORY_ICONS.first(), imageData = null)
                        }) {
                            Text("Nova categoria")
                        }
                    }

                    if (visibleCategories.isEmpty() && visibleNotes.isEmpty()) {
                        Text(
                            "Nada por aqui ainda. Toque em + para criar uma anotação.",
                            style = MaterialTheme.typography.bodyMedium,
                        )
                    } else {
                        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            items(visibleCategories, key = { "category-${it.id}" }) { category ->
                                CategoryRow(
                                    category = category,
                                    noteCount = notes.count { it.categoryId == category.id },
                                    onClick = { activeCategoryId = category.id },
                                    onEdit = { categoryEditor = CategoryEditorState(category.id, category.name, category.icon, category.imageData) },
                                    onDelete = { categoryToDelete = category },
                                )
                            }
                            items(visibleNotes, key = { "note-${it.id}" }) { note ->
                                NoteRow(
                                    note = note,
                                    onClick = { viewingNoteId = note.id },
                                    onDelete = { noteToDelete = note },
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    val pendingDeleteNote = noteToDelete
    if (pendingDeleteNote != null) {
        AlertDialog(
            onDismissRequest = { noteToDelete = null },
            title = { Text("Excluir anotação") },
            text = { Text("Excluir \"${pendingDeleteNote.title}\"?") },
            confirmButton = {
                TextButton(onClick = {
                    scope.launch { repository.deleteNote(pendingDeleteNote.id) }
                    if (viewingNoteId == pendingDeleteNote.id) viewingNoteId = null
                    noteToDelete = null
                }) { Text("Excluir") }
            },
            dismissButton = {
                TextButton(onClick = { noteToDelete = null }) { Text("Cancelar") }
            },
        )
    }

    val pendingCategoryEditor = categoryEditor
    if (pendingCategoryEditor != null) {
        CategoryEditorDialog(
            state = pendingCategoryEditor,
            onNameChange = { categoryEditor = pendingCategoryEditor.copy(name = it) },
            onIconChange = { categoryEditor = pendingCategoryEditor.copy(icon = it) },
            onPickImage = { categoryImagePicker.launch("image/*") },
            onRemoveImage = { categoryEditor = pendingCategoryEditor.copy(imageData = null) },
            onCancel = { categoryEditor = null },
            onSave = {
                val name = pendingCategoryEditor.name.trim()
                if (name.isBlank()) return@CategoryEditorDialog
                scope.launch {
                    if (pendingCategoryEditor.id != null) {
                        categoryRepository.updateCategory(
                            pendingCategoryEditor.id,
                            name,
                            pendingCategoryEditor.icon,
                            pendingCategoryEditor.imageData,
                        )
                    } else {
                        categoryRepository.createCategory(name, pendingCategoryEditor.icon, pendingCategoryEditor.imageData)
                    }
                    categoryEditor = null
                }
            },
        )
    }

    val pendingDeleteCategory = categoryToDelete
    if (pendingDeleteCategory != null) {
        AlertDialog(
            onDismissRequest = { categoryToDelete = null },
            title = { Text("Excluir categoria") },
            text = { Text("Excluir \"${pendingDeleteCategory.name}\"? As anotações dentro dela deixam de ter categoria.") },
            confirmButton = {
                TextButton(onClick = {
                    scope.launch { categoryRepository.deleteCategory(pendingDeleteCategory.id) }
                    if (activeCategoryId == pendingDeleteCategory.id) activeCategoryId = null
                    categoryToDelete = null
                }) { Text("Excluir") }
            },
            dismissButton = {
                TextButton(onClick = { categoryToDelete = null }) { Text("Cancelar") }
            },
        )
    }
}

@Composable
private fun NoteRow(note: NoteEntity, onClick: () -> Unit, onDelete: () -> Unit) {
    val thumbnail = remember(note.imageData) { decodeThumbnail(note.imageData) }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(
            modifier = Modifier
                .size(48.dp)
                .clip(CircleShape),
        ) {
            if (thumbnail != null) {
                Image(
                    bitmap = thumbnail,
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize(),
                )
            } else {
                Surface(modifier = Modifier.fillMaxSize(), color = Color(0xFF334155)) {}
            }
        }
        Column(modifier = Modifier.weight(1f)) {
            Text(note.title, style = MaterialTheme.typography.titleMedium)
            Text(
                note.description.take(140),
                style = MaterialTheme.typography.bodySmall,
                maxLines = 2,
            )
        }
        TextButton(onClick = onDelete) { Text("Excluir") }
    }
}

@Composable
private fun CategoryRow(
    category: CategoryEntity,
    noteCount: Int,
    onClick: () -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
) {
    val thumbnail = remember(category.imageData) { decodeThumbnail(category.imageData) }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(
            modifier = Modifier
                .size(48.dp)
                .clip(RoundedCornerShape(12.dp))
                .background(if (thumbnail != null) Color.Transparent else Color(0xFF6366F1)),
            contentAlignment = Alignment.Center,
        ) {
            if (thumbnail != null) {
                Image(
                    bitmap = thumbnail,
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize(),
                )
            } else {
                Text(iconGlyph(category.icon), fontSize = 22.sp)
            }
        }
        Column(modifier = Modifier.weight(1f)) {
            Text(category.name, style = MaterialTheme.typography.titleMedium)
            Text(
                if (noteCount == 1) "1 anotação" else "$noteCount anotações",
                style = MaterialTheme.typography.bodySmall,
            )
        }
        TextButton(onClick = onEdit) { Text("Editar") }
        TextButton(onClick = onDelete) { Text("Excluir") }
    }
}

@Composable
private fun NoteViewScreen(
    note: NoteEntity,
    category: CategoryEntity?,
    onBack: () -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
) {
    KeepScreenOn()

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            TextButton(onClick = onBack) { Text("← Voltar") }
        }

        val thumbnail = remember(note.imageData) { decodeThumbnail(note.imageData) }
        if (thumbnail != null) {
            Box(
                modifier = Modifier
                    .size(96.dp)
                    .clip(RoundedCornerShape(12.dp)),
            ) {
                Image(
                    bitmap = thumbnail,
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize(),
                )
            }
        }

        Text(note.title, style = MaterialTheme.typography.headlineSmall)
        if (category != null) {
            val categoryThumbnail = remember(category.imageData) { decodeThumbnail(category.imageData) }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (categoryThumbnail != null) {
                    Box(modifier = Modifier.size(20.dp).clip(RoundedCornerShape(5.dp))) {
                        Image(
                            bitmap = categoryThumbnail,
                            contentDescription = null,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.fillMaxSize(),
                        )
                    }
                } else {
                    Text(iconGlyph(category.icon))
                }
                Text(category.name, style = MaterialTheme.typography.bodyMedium)
            }
        }

        MarkdownView(
            markdown = note.description,
            modifier = Modifier.fillMaxWidth(),
        )

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(onClick = onDelete) { Text("Excluir") }
            Button(onClick = onEdit) { Text("Editar") }
        }
    }
}

@Composable
private fun EditorScreen(
    state: EditorState,
    categories: List<CategoryEntity>,
    onTitleChange: (String) -> Unit,
    onDescriptionChange: (String) -> Unit,
    onCategoryChange: (String?) -> Unit,
    onPickImage: () -> Unit,
    onRemoveImage: () -> Unit,
    onCancel: () -> Unit,
    onSave: () -> Unit,
) {
    KeepScreenOn()
    var categoryMenuExpanded by remember { mutableStateOf(false) }
    val selectedCategoryName = categories.find { it.id == state.categoryId }?.name ?: "Sem categoria"

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(if (state.id != null) "Editar anotação" else "Nova anotação", style = MaterialTheme.typography.headlineSmall)

        val thumbnail = remember(state.imageData) { decodeThumbnail(state.imageData) }
        Box(
            modifier = Modifier
                .size(96.dp)
                .clip(RoundedCornerShape(12.dp))
                .clickable(onClick = onPickImage),
        ) {
            if (thumbnail != null) {
                Image(
                    bitmap = thumbnail,
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize(),
                )
            } else {
                Surface(modifier = Modifier.fillMaxSize(), color = Color(0xFF334155)) {}
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(onClick = onPickImage) { Text("Escolher imagem") }
            if (state.imageData != null) {
                TextButton(onClick = onRemoveImage) { Text("Remover imagem") }
            }
        }

        OutlinedTextField(
            modifier = Modifier.fillMaxWidth(),
            value = state.title,
            onValueChange = onTitleChange,
            label = { Text("Título") },
            singleLine = true,
        )

        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text("Categoria", style = MaterialTheme.typography.labelMedium)
            Box {
                OutlinedButton(
                    modifier = Modifier.fillMaxWidth(),
                    onClick = { categoryMenuExpanded = true },
                ) {
                    Text(selectedCategoryName)
                }
                DropdownMenu(
                    expanded = categoryMenuExpanded,
                    onDismissRequest = { categoryMenuExpanded = false },
                ) {
                    DropdownMenuItem(
                        text = { Text("Sem categoria") },
                        onClick = {
                            onCategoryChange(null)
                            categoryMenuExpanded = false
                        },
                    )
                    categories.forEach { category ->
                        DropdownMenuItem(
                            text = { Text("${iconGlyph(category.icon)} ${category.name}") },
                            onClick = {
                                onCategoryChange(category.id)
                                categoryMenuExpanded = false
                            },
                        )
                    }
                }
            }
        }

        OutlinedTextField(
            modifier = Modifier
                .fillMaxWidth()
                .height(220.dp),
            value = state.description,
            onValueChange = onDescriptionChange,
            label = { Text("Descrição em Markdown") },
        )

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(onClick = onCancel) { Text("Cancelar") }
            Button(onClick = onSave) { Text("Salvar") }
        }
    }
}

@Composable
private fun CategoryEditorDialog(
    state: CategoryEditorState,
    onNameChange: (String) -> Unit,
    onIconChange: (String) -> Unit,
    onPickImage: () -> Unit,
    onRemoveImage: () -> Unit,
    onCancel: () -> Unit,
    onSave: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onCancel,
        title = { Text(if (state.id != null) "Editar categoria" else "Nova categoria") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                val thumbnail = remember(state.imageData) { decodeThumbnail(state.imageData) }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Box(
                        modifier = Modifier
                            .size(56.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(if (thumbnail != null) Color.Transparent else Color(0xFF6366F1))
                            .clickable(onClick = onPickImage),
                        contentAlignment = Alignment.Center,
                    ) {
                        if (thumbnail != null) {
                            Image(
                                bitmap = thumbnail,
                                contentDescription = null,
                                contentScale = ContentScale.Crop,
                                modifier = Modifier.fillMaxSize(),
                            )
                        } else {
                            Text(iconGlyph(state.icon), fontSize = 24.sp)
                        }
                    }
                    Column {
                        TextButton(onClick = onPickImage) { Text("Escolher imagem") }
                        if (state.imageData != null) {
                            TextButton(onClick = onRemoveImage) { Text("Remover imagem") }
                        }
                    }
                }
                OutlinedTextField(
                    modifier = Modifier.fillMaxWidth(),
                    value = state.name,
                    onValueChange = onNameChange,
                    singleLine = true,
                    label = { Text("Nome") },
                )
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    CATEGORY_ICONS.chunked(5).forEach { row ->
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            row.forEach { icon ->
                                val selected = icon == state.icon
                                Box(
                                    modifier = Modifier
                                        .size(44.dp)
                                        .clip(RoundedCornerShape(10.dp))
                                        .background(if (selected) Color(0xFF6366F1) else Color(0xFF334155))
                                        .clickable { onIconChange(icon) },
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Text(iconGlyph(icon), fontSize = 20.sp)
                                }
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onSave) { Text("Salvar") }
        },
        dismissButton = {
            TextButton(onClick = onCancel) { Text("Cancelar") }
        },
    )
}

@Composable
private fun MarkdownView(markdown: String, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val textColor = MaterialTheme.colorScheme.onSurface.toArgb()
    val linkColor = MaterialTheme.colorScheme.primary.toArgb()
    val quoteColor = MaterialTheme.colorScheme.primary.toArgb()
    val codeTextColor = MaterialTheme.colorScheme.onSurfaceVariant.toArgb()
    val codeBackgroundColor = MaterialTheme.colorScheme.surfaceVariant.toArgb()

    val markwon = remember(context, linkColor, quoteColor, codeTextColor, codeBackgroundColor) {
        Markwon.builder(context)
            .usePlugin(LinkifyPlugin.create())
            .usePlugin(object : AbstractMarkwonPlugin() {
                override fun configureTheme(builder: MarkwonTheme.Builder) {
                    builder
                        .linkColor(linkColor)
                        .blockQuoteColor(quoteColor)
                        .codeTextColor(codeTextColor)
                        .codeBackgroundColor(codeBackgroundColor)
                        .codeBlockTextColor(codeTextColor)
                        .codeBlockBackgroundColor(codeBackgroundColor)
                }
            })
            .build()
    }

    AndroidView(
        modifier = modifier,
        factory = {
            TextView(it).apply {
                movementMethod = LinkMovementMethod.getInstance()
                textSize = 15f
                setLineSpacing(6f, 1.15f)
            }
        },
        update = { textView ->
            textView.setTextColor(textColor)
            markwon.setMarkdown(textView, markdown)
        },
    )
}
