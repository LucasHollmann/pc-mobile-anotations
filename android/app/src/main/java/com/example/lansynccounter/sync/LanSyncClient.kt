package com.example.lansynccounter.sync

import android.content.Context
import android.os.Build
import androidx.core.content.edit
import com.example.lansynccounter.data.CATEGORY_ICONS
import com.example.lansynccounter.data.CategoryEntity
import com.example.lansynccounter.data.CategoryRepository
import com.example.lansynccounter.data.NoteEntity
import com.example.lansynccounter.data.NoteRepository
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

private const val PROTOCOL_VERSION = 3
private const val MAX_NOTES_PER_SYNC = 2000
private const val MAX_CATEGORIES_PER_SYNC = 500
private const val MAX_TITLE_LENGTH = 200
private const val MAX_DESCRIPTION_LENGTH = 20_000
private const val MAX_IMAGE_DATA_LENGTH = 700_000
private const val MAX_CATEGORY_NAME_LENGTH = 80
private const val SYNC_TIMEOUT_MS = 20_000L

class LanSyncClient(
    context: Context,
    private val repository: NoteRepository,
    private val categoryRepository: CategoryRepository,
) {
    private val preferences = context.getSharedPreferences("lan-sync", Context.MODE_PRIVATE)
    private val client = OkHttpClient.Builder()
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .build()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val pendingSyncs = ConcurrentHashMap<String, CompletableDeferred<Boolean>>()
    private val _status = MutableStateFlow("desconectado")
    private val _lastMessage = MutableStateFlow("pronto")
    val status: StateFlow<String> = _status
    val lastMessage: StateFlow<String> = _lastMessage

    @Volatile
    private var webSocket: WebSocket? = null

    fun connect(host: String, port: Int, pairingCode: String) {
        if (!isPrivateIpv4(host)) {
            _lastMessage.value = "Informe um endereço IPv4 privado da rede local."
            return
        }
        if (port !in 1..65535) {
            _lastMessage.value = "A porta deve estar entre 1 e 65535."
            return
        }

        val token = preferences.getString("device_token", null)
        if (token == null && !pairingCode.matches(Regex("\\d{6}"))) {
            _lastMessage.value = "Informe o código de pareamento exibido no desktop."
            return
        }

        disconnect()
        _status.value = "conectando"
        _lastMessage.value = "Conectando ao desktop..."
        val request = Request.Builder().url("ws://$host:$port/ws").build()
        webSocket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(socket: WebSocket, response: Response) {
                _status.value = "conectado"
                if (token != null) {
                    sendHello(socket, token)
                } else {
                    val payload = JSONObject()
                        .put("deviceName", Build.MODEL ?: "Android")
                        .put("code", pairingCode)
                    socket.send(envelope("pair", payload))
                    _lastMessage.value = "Solicitação de pareamento enviada."
                }
            }

            override fun onMessage(socket: WebSocket, text: String) {
                processMessage(socket, text)
            }

            override fun onClosed(socket: WebSocket, code: Int, reason: String) {
                if (webSocket === socket) {
                    webSocket = null
                    _status.value = "desconectado"
                }
                if (reason.isNotBlank()) _lastMessage.value = reason
                failAllPendingSyncs()
            }

            override fun onFailure(socket: WebSocket, error: Throwable, response: Response?) {
                if (webSocket === socket) {
                    webSocket = null
                    _status.value = "desconectado"
                }
                _lastMessage.value = "Falha de conexão: ${error.message ?: "erro de rede"}"
                failAllPendingSyncs()
            }
        })
    }

    fun disconnect() {
        webSocket?.close(1000, "Desconectado pelo usuário")
        webSocket = null
        _status.value = "desconectado"
        failAllPendingSyncs()
    }

    fun close() {
        disconnect()
        scope.cancel()
        client.dispatcher.executorService.shutdown()
        client.connectionPool.evictAll()
    }

    /** Sends the full local notes/categories snapshot to the desktop and merges its reply. Can be called from either device. */
    suspend fun sync(): Boolean {
        val socket = webSocket
        if (socket == null) {
            _lastMessage.value = "Não conectado ao PC."
            return false
        }

        val operationId = UUID.randomUUID().toString()
        val deferred = CompletableDeferred<Boolean>()
        pendingSyncs[operationId] = deferred

        try {
            val notes = repository.getFullSnapshot()
            val categories = categoryRepository.getFullSnapshot()
            val notesJson = JSONArray()
            for (note in notes) notesJson.put(note.toJson())
            val categoriesJson = JSONArray()
            for (category in categories) categoriesJson.put(category.toJson())
            socket.send(
                envelope(
                    "notes_sync",
                    JSONObject().put("notes", notesJson).put("categories", categoriesJson),
                    operationId,
                ),
            )

            val result = withTimeoutOrNull(SYNC_TIMEOUT_MS) { deferred.await() }
            if (result == null) {
                _lastMessage.value = "Tempo esgotado aguardando o PC responder a sincronização."
                return false
            }
            return result
        } finally {
            pendingSyncs.remove(operationId)
        }
    }

    private fun failAllPendingSyncs() {
        for (deferred in pendingSyncs.values) {
            deferred.complete(false)
        }
        pendingSyncs.clear()
    }

    private fun processMessage(socket: WebSocket, text: String) {
        val message = try {
            JSONObject(text)
        } catch (_: Exception) {
            _lastMessage.value = "O desktop enviou uma mensagem inválida."
            return
        }

        val type = message.opt("type") as? String ?: ""
        val id = message.opt("id") as? String ?: ""
        val payload = message.optJSONObject("payload")
        if (type.isBlank() || type.length > 40 || id.isBlank() || id.length > 128 || payload == null) {
            _lastMessage.value = "O desktop enviou uma mensagem incompleta."
            return
        }

        when (type) {
            "pair_result" -> {
                if (payload.optString("status") != "accepted") {
                    _lastMessage.value = "O pareamento foi recusado."
                    return
                }
                val token = payload.optString("token")
                if (token.isBlank()) {
                    _lastMessage.value = "A resposta de pareamento não contém credencial."
                    return
                }
                preferences.edit { putString("device_token", token) }
                sendHello(socket, token)
                _lastMessage.value = "Dispositivo pareado com o desktop."
            }

            "hello" -> {
                _status.value = "conectado"
                _lastMessage.value = "Conectado ao desktop."
            }

            "notes_sync" -> {
                val syncPayload = parseSyncPayload(payload) ?: run {
                    _lastMessage.value = "O desktop enviou dados de sincronização inválidos."
                    return
                }

                scope.launch {
                    try {
                        repository.mergeRemoteNotes(syncPayload.notes)
                        categoryRepository.mergeRemoteCategories(syncPayload.categories)
                        val notesSnapshot = repository.getFullSnapshot()
                        val categoriesSnapshot = categoryRepository.getFullSnapshot()
                        val notesJson = JSONArray()
                        for (note in notesSnapshot) notesJson.put(note.toJson())
                        val categoriesJson = JSONArray()
                        for (category in categoriesSnapshot) categoriesJson.put(category.toJson())
                        socket.send(
                            envelope(
                                "notes_sync_result",
                                JSONObject().put("notes", notesJson).put("categories", categoriesJson),
                                id,
                            ),
                        )
                        _lastMessage.value = "Sincronização concluída: ${notesSnapshot.size} anotações."
                    } catch (error: Exception) {
                        _lastMessage.value = "Falha ao salvar os dados no Room: ${error.message ?: "erro local"}"
                    }
                }
            }

            "notes_sync_result" -> {
                val pending = pendingSyncs.remove(id)
                if (pending == null) return

                val syncPayload = parseSyncPayload(payload) ?: run {
                    _lastMessage.value = "O PC enviou um resultado de sincronização inválido."
                    pending.complete(false)
                    return
                }

                scope.launch {
                    try {
                        repository.mergeRemoteNotes(syncPayload.notes)
                        categoryRepository.mergeRemoteCategories(syncPayload.categories)
                        _lastMessage.value = "Sincronização concluída: ${syncPayload.notes.size} anotações no PC."
                        pending.complete(true)
                    } catch (error: Exception) {
                        _lastMessage.value = "Falha ao aplicar os dados recebidos: ${error.message ?: "erro local"}"
                        pending.complete(false)
                    }
                }
            }

            "error" -> _lastMessage.value = payload.optString("message", "Erro enviado pelo desktop.")
            "pong" -> _lastMessage.value = "Conexão ativa."
            else -> _lastMessage.value = "Tipo de mensagem não suportado: $type"
        }
    }

    private fun sendHello(socket: WebSocket, token: String) {
        socket.send(
            envelope(
                "hello",
                JSONObject()
                    .put("app", "android")
                    .put("protocolVersion", PROTOCOL_VERSION)
                    .put("deviceName", Build.MODEL ?: "Android")
                    .put("token", token),
            ),
        )
    }

    private fun envelope(type: String, payload: JSONObject, id: String = UUID.randomUUID().toString()) =
        JSONObject()
            .put("type", type)
            .put("id", id)
            .put("payload", payload)
            .toString()

    private fun isPrivateIpv4(host: String): Boolean {
        val parts = host.split('.')
        if (parts.size != 4) return false
        val octets = parts.map { it.toIntOrNull() ?: return false }
        if (octets.any { it !in 0..255 }) return false

        return octets[0] == 10 ||
            (octets[0] == 172 && octets[1] in 16..31) ||
            (octets[0] == 192 && octets[1] == 168)
    }
}

private class SyncPayload(val notes: List<NoteEntity>, val categories: List<CategoryEntity>)

private fun parseSyncPayload(payload: JSONObject): SyncPayload? {
    val notesArray = payload.optJSONArray("notes")
    if (notesArray == null || notesArray.length() > MAX_NOTES_PER_SYNC) return null
    val remoteNotes = parseNotesArray(notesArray) ?: return null

    val categoriesArray = payload.optJSONArray("categories")
    if (categoriesArray == null || categoriesArray.length() > MAX_CATEGORIES_PER_SYNC) return null
    val remoteCategories = parseCategoriesArray(categoriesArray) ?: return null

    return SyncPayload(remoteNotes, remoteCategories)
}

private fun parseNotesArray(notesArray: JSONArray): List<NoteEntity>? {
    val notes = mutableListOf<NoteEntity>()
    for (index in 0 until notesArray.length()) {
        val noteJson = notesArray.optJSONObject(index) ?: return null
        notes.add(parseNote(noteJson) ?: return null)
    }
    return notes
}

private fun parseNote(json: JSONObject): NoteEntity? {
    val id = json.opt("id") as? String
    val title = json.opt("title") as? String
    val description = json.opt("description") as? String
    val imageData = json.opt("imageData") as? String
    val categoryId = json.opt("categoryId") as? String
    val createdAt = json.opt("createdAt") as? String
    val updatedAt = json.opt("updatedAt") as? String
    val versionNumber = json.opt("version") as? Number
    val deleted = json.opt("deleted") as? Boolean

    if (id.isNullOrBlank() || id.length > 128) return null
    if (title == null || title.length > MAX_TITLE_LENGTH) return null
    if (description == null || description.length > MAX_DESCRIPTION_LENGTH) return null
    if (imageData != null && imageData.length > MAX_IMAGE_DATA_LENGTH) return null
    if (categoryId != null && (categoryId.isBlank() || categoryId.length > 128)) return null
    if (createdAt.isNullOrBlank() || updatedAt.isNullOrBlank()) return null
    if (versionNumber == null || deleted == null) return null

    try {
        Instant.parse(createdAt)
        Instant.parse(updatedAt)
    } catch (_: Exception) {
        return null
    }

    val version = versionNumber.toLong()
    if (version < 1) return null

    return NoteEntity(id, title, description, imageData, categoryId, createdAt, updatedAt, version, deleted)
}

private fun parseCategoriesArray(categoriesArray: JSONArray): List<CategoryEntity>? {
    val categories = mutableListOf<CategoryEntity>()
    for (index in 0 until categoriesArray.length()) {
        val categoryJson = categoriesArray.optJSONObject(index) ?: return null
        categories.add(parseCategory(categoryJson) ?: return null)
    }
    return categories
}

private fun parseCategory(json: JSONObject): CategoryEntity? {
    val id = json.opt("id") as? String
    val name = json.opt("name") as? String
    val icon = json.opt("icon") as? String
    val imageData = json.opt("imageData") as? String
    val createdAt = json.opt("createdAt") as? String
    val updatedAt = json.opt("updatedAt") as? String
    val versionNumber = json.opt("version") as? Number
    val deleted = json.opt("deleted") as? Boolean

    if (id.isNullOrBlank() || id.length > 128) return null
    if (name == null || name.length > MAX_CATEGORY_NAME_LENGTH) return null
    if (icon == null || icon !in CATEGORY_ICONS) return null
    if (imageData != null && imageData.length > MAX_IMAGE_DATA_LENGTH) return null
    if (createdAt.isNullOrBlank() || updatedAt.isNullOrBlank()) return null
    if (versionNumber == null || deleted == null) return null

    try {
        Instant.parse(createdAt)
        Instant.parse(updatedAt)
    } catch (_: Exception) {
        return null
    }

    val version = versionNumber.toLong()
    if (version < 1) return null

    return CategoryEntity(id, name, icon, imageData, createdAt, updatedAt, version, deleted)
}

private fun NoteEntity.toJson(): JSONObject =
    JSONObject()
        .put("id", id)
        .put("title", title)
        .put("description", description)
        .put("imageData", imageData ?: JSONObject.NULL)
        .put("categoryId", categoryId ?: JSONObject.NULL)
        .put("createdAt", createdAt)
        .put("updatedAt", updatedAt)
        .put("version", version)
        .put("deleted", deleted)

private fun CategoryEntity.toJson(): JSONObject =
    JSONObject()
        .put("id", id)
        .put("name", name)
        .put("icon", icon)
        .put("imageData", imageData ?: JSONObject.NULL)
        .put("createdAt", createdAt)
        .put("updatedAt", updatedAt)
        .put("version", version)
        .put("deleted", deleted)
