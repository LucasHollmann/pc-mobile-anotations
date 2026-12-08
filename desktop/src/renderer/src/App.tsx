import { useEffect, useMemo, useState, type ChangeEvent, type ReactNode } from 'react'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import type {
  CategoryData,
  CategoryIcon,
  CategoryInput,
  NoteData,
  NoteInput,
  ServerStatusEvent,
  ConnectionStatusEvent,
} from '../../preload'

const CATEGORY_ICONS: readonly CategoryIcon[] = [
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
]

const MAX_IMAGE_DIMENSION = 512
const JPEG_QUALITY = 0.8
const AVATAR_TONES = ['avatar-0', 'avatar-1', 'avatar-2', 'avatar-3', 'avatar-4']

function renderMarkdown(markdown: string): string {
  const html = marked.parse(markdown, { async: false }) as string
  return DOMPurify.sanitize(html)
}

async function resizeImageFile(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error ?? new Error('Falha ao ler o arquivo de imagem.'))
    reader.readAsDataURL(file)
  })

  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Falha ao carregar a imagem selecionada.'))
    img.src = dataUrl
  })

  const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(image.naturalWidth, image.naturalHeight))
  const width = Math.max(1, Math.round(image.naturalWidth * scale))
  const height = Math.max(1, Math.round(image.naturalHeight * scale))

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Não foi possível processar a imagem selecionada.')
  context.drawImage(image, 0, 0, width, height)

  return canvas.toDataURL('image/jpeg', JPEG_QUALITY)
}

function initialsOf(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return '?'
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return (words[0][0] + words[1][0]).toUpperCase()
}

function toneFor(id: string): string {
  let hash = 0
  for (let index = 0; index < id.length; index += 1) {
    hash = (hash * 31 + id.charCodeAt(index)) >>> 0
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length]
}

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime()
  const diffMin = Math.round(diffMs / 60_000)
  if (diffMin < 1) return 'agora mesmo'
  if (diffMin < 60) return `há ${diffMin} min`
  const diffHour = Math.round(diffMin / 60)
  if (diffHour < 24) return `há ${diffHour} h`
  const diffDay = Math.round(diffHour / 24)
  if (diffDay < 30) return `há ${diffDay} d`
  return new Date(iso).toLocaleDateString('pt-BR')
}

type IconProps = { className?: string }

function PlusIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  )
}

function PencilIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 3a2.1 2.1 0 0 1 3 3L8 18l-4.5 1.5L5 15Z" />
    </svg>
  )
}

function TrashIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
    </svg>
  )
}

function LinkIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 13a5 5 0 0 0 7.07 0l2.83-2.83a5 5 0 0 0-7.07-7.07L11.5 4.5" />
      <path d="M14 11a5 5 0 0 0-7.07 0L4.1 13.83a5 5 0 0 0 7.07 7.07L12.5 19.5" />
    </svg>
  )
}

function SyncIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="23 4 23 10 17 10" />
      <polyline points="1 20 1 14 7 14" />
      <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10" />
      <path d="M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
    </svg>
  )
}

function CameraIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2Z" />
      <circle cx="12" cy="13" r="4" />
    </svg>
  )
}

function CloseIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  )
}

function NotebookIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2Z" />
      <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7Z" />
    </svg>
  )
}

function ArrowLeftIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="19" y1="12" x2="5" y2="12" />
      <polyline points="12 19 5 12 12 5" />
    </svg>
  )
}

function ChevronIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="6 9 12 15 18 9" />
    </svg>
  )
}

function FolderIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
    </svg>
  )
}

function StarIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="12 2 15 9 22 9.5 16.5 14 18 21 12 17.3 6 21 7.5 14 2 9.5 9 9" />
    </svg>
  )
}

function HeartIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 21s-7-4.35-9.5-8.5C1 9 2.5 5.5 6 5.5c2 0 3.3 1.2 4 2.3.7-1.1 2-2.3 4-2.3 3.5 0 5 3.5 3.5 7C19 16.65 12 21 12 21Z" />
    </svg>
  )
}

function HomeIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 11l9-8 9 8" />
      <path d="M5 10v10h14V10" />
    </svg>
  )
}

function BriefcaseIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="7" width="20" height="14" rx="2" />
      <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </svg>
  )
}

function BookIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v16H6.5A2.5 2.5 0 0 0 4 20.5Z" />
      <path d="M4 19.5V4.5" />
    </svg>
  )
}

function TagIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20.59 13.41 11 22l-9-9 8.59-8.59A2 2 0 0 1 12 4h7a1 1 0 0 1 1 1v7a2 2 0 0 1-.41 1.41Z" />
      <circle cx="15.5" cy="8.5" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  )
}

function LightbulbIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 18h6" />
      <path d="M10 22h4" />
      <path d="M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.1V17h6v-.2c0-.8.4-1.6 1-2.1A7 7 0 0 0 12 2Z" />
    </svg>
  )
}

function CartIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="9" cy="21" r="1" fill="currentColor" stroke="none" />
      <circle cx="20" cy="21" r="1" fill="currentColor" stroke="none" />
      <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
    </svg>
  )
}

function CalendarIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="3" y1="10" x2="21" y2="10" />
    </svg>
  )
}

const CATEGORY_ICON_COMPONENTS: Record<CategoryIcon, (props: IconProps) => ReactNode> = {
  folder: FolderIcon,
  star: StarIcon,
  heart: HeartIcon,
  home: HomeIcon,
  briefcase: BriefcaseIcon,
  book: BookIcon,
  tag: TagIcon,
  lightbulb: LightbulbIcon,
  cart: CartIcon,
  calendar: CalendarIcon,
}

function CategoryIconView({ icon, className }: { icon: CategoryIcon; className?: string }) {
  const Icon = CATEGORY_ICON_COMPONENTS[icon] ?? FolderIcon
  return <>{Icon({ className })}</>
}

function StatusPill({ tone, children }: { tone: 'good' | 'bad' | 'neutral'; children: ReactNode }) {
  return (
    <span className="status-pill">
      <span className={`status-dot ${tone}`} />
      {children}
    </span>
  )
}

function MarkdownPreview({ markdown, className }: { markdown: string; className?: string }) {
  const html = useMemo(() => renderMarkdown(markdown), [markdown])
  return <div className={`markdown-preview ${className ?? ''}`} dangerouslySetInnerHTML={{ __html: html }} />
}

function NoteAvatar({ note, size }: { note: Pick<NoteData, 'id' | 'title' | 'imageData'>; size: 'card' | 'editor' }) {
  if (note.imageData) {
    return <img className={`note-avatar note-avatar-${size}`} src={note.imageData} alt="" />
  }
  return (
    <div className={`note-avatar note-avatar-${size} ${toneFor(note.id)}`}>
      {initialsOf(note.title)}
    </div>
  )
}

function CategoryBadge({ category, size }: { category: Pick<CategoryData, 'icon' | 'imageData'>; size: 'card' | 'header' | 'editor' }) {
  if (category.imageData) {
    return <img className={`category-badge-${size}`} src={category.imageData} alt="" />
  }
  return (
    <div className={`category-icon-badge category-badge-${size}`}>
      <CategoryIconView icon={category.icon} />
    </div>
  )
}

type EditorState = {
  id: string | null
  title: string
  description: string
  imageData: string | null
  categoryId: string | null
}

type CategoryEditorState = {
  id: string | null
  name: string
  icon: CategoryIcon
  imageData: string | null
}

const emptyCategoryEditor: CategoryEditorState = { id: null, name: '', icon: 'folder', imageData: null }

export default function App() {
  const [notes, setNotes] = useState<NoteData[]>([])
  const [categories, setCategories] = useState<CategoryData[]>([])
  const [activeCategoryId, setActiveCategoryId] = useState<string | null>(null)
  const [server, setServer] = useState<ServerStatusEvent>({ status: 'starting' })
  const [connection, setConnection] = useState<ConnectionStatusEvent>({ status: 'disconnected' })
  const [addresses, setAddresses] = useState<string[]>([])
  const [port, setPort] = useState(47831)
  const [message, setMessage] = useState('Carregando anotações locais...')
  const [pairingCode, setPairingCode] = useState<string>()
  const [pairingExpiry, setPairingExpiry] = useState<number>()
  const [busy, setBusy] = useState(false)
  const [connectionPanelOpen, setConnectionPanelOpen] = useState(true)
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [categoryEditor, setCategoryEditor] = useState<CategoryEditorState | null>(null)

  useEffect(() => {
    let active = true
    const unsubscribeServer = window.lanSync.onServerStatus(setServer)
    const unsubscribeConnection = window.lanSync.onConnectionStatus((event) => {
      setConnection(event)
      if (event.status === 'connected') {
        setPairingCode(undefined)
        setPairingExpiry(undefined)
      }
    })
    const unsubscribeAddresses = window.lanSync.onNetworkAddresses(setAddresses)
    const unsubscribeNotes = window.lanSync.onNotesUpdated((updatedNotes, updatedCategories) => {
      setNotes(updatedNotes)
      setCategories(updatedCategories)
      setMessage('O Android sincronizou novas anotações.')
    })

    void Promise.all([window.lanSync.listNotes(), window.lanSync.listCategories(), window.lanSync.getServerState()])
      .then(([savedNotes, savedCategories, serverState]) => {
        if (!active) return
        setNotes(savedNotes)
        setCategories(savedCategories)
        setServer(serverState.server)
        setConnection(serverState.connection)
        setAddresses(serverState.addresses)
        setPort(serverState.port)
        setMessage('Anotações carregadas do SQLite local.')
      })
      .catch((error: unknown) => {
        if (active) setMessage(error instanceof Error ? error.message : 'Falha ao carregar as anotações.')
      })

    return () => {
      active = false
      unsubscribeServer()
      unsubscribeConnection()
      unsubscribeAddresses()
      unsubscribeNotes()
    }
  }, [])

  const handleSync = async () => {
    setBusy(true)
    try {
      const result = await window.lanSync.syncNotes()
      setNotes(result.notes)
      setCategories(result.categories)
      setMessage(result.message)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Falha na sincronização.')
    } finally {
      setBusy(false)
    }
  }

  const handlePairing = async () => {
    try {
      const pairing = await window.lanSync.generatePairingCode()
      setPairingCode(pairing.code)
      setPairingExpiry(pairing.expiresAt)
      setMessage('Informe o código de pareamento no Android. Ele expira em 2 minutos.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Não foi possível gerar o código de pareamento.')
    }
  }

  const openNewNote = () => setEditor({ id: null, title: '', description: '', imageData: null, categoryId: activeCategoryId })
  const openEditNote = (note: NoteData) => setEditor({
    id: note.id,
    title: note.title,
    description: note.description,
    imageData: note.imageData,
    categoryId: note.categoryId,
  })
  const closeEditor = () => setEditor(null)

  const handleImageChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const imageData = await resizeImageFile(file)
      setEditor((current) => (current ? { ...current, imageData } : current))
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Falha ao processar a imagem.')
    }
  }

  const handleSaveNote = async () => {
    if (!editor) return
    const title = editor.title.trim()
    if (!title) {
      setMessage('Informe um título para a anotação.')
      return
    }
    const input: NoteInput = {
      title,
      description: editor.description,
      imageData: editor.imageData,
      categoryId: editor.categoryId,
    }
    setBusy(true)
    try {
      if (editor.id) {
        const updated = await window.lanSync.updateNote(editor.id, input)
        setNotes((current) => current.map((note) => (note.id === updated.id ? updated : note)))
        setMessage('Anotação atualizada.')
      } else {
        const created = await window.lanSync.createNote(input)
        setNotes((current) => [created, ...current])
        setMessage('Anotação criada.')
      }
      setEditor(null)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Falha ao salvar a anotação.')
    } finally {
      setBusy(false)
    }
  }

  const handleDeleteNote = async (note: NoteData) => {
    if (!window.confirm(`Excluir a anotação "${note.title}"?`)) return
    setBusy(true)
    try {
      await window.lanSync.deleteNote(note.id)
      setNotes((current) => current.filter((item) => item.id !== note.id))
      setMessage('Anotação excluída.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Falha ao excluir a anotação.')
    } finally {
      setBusy(false)
    }
  }

  const openNewCategory = () => setCategoryEditor(emptyCategoryEditor)
  const openEditCategory = (category: CategoryData) =>
    setCategoryEditor({ id: category.id, name: category.name, icon: category.icon, imageData: category.imageData })
  const closeCategoryEditor = () => setCategoryEditor(null)

  const handleCategoryImageChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const imageData = await resizeImageFile(file)
      setCategoryEditor((current) => (current ? { ...current, imageData } : current))
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Falha ao processar a imagem.')
    }
  }

  const handleSaveCategory = async () => {
    if (!categoryEditor) return
    const name = categoryEditor.name.trim()
    if (!name) {
      setMessage('Informe um nome para a categoria.')
      return
    }
    const input: CategoryInput = { name, icon: categoryEditor.icon, imageData: categoryEditor.imageData }
    setBusy(true)
    try {
      if (categoryEditor.id) {
        const updated = await window.lanSync.updateCategory(categoryEditor.id, input)
        setCategories((current) => current.map((category) => (category.id === updated.id ? updated : category)))
        setMessage('Categoria atualizada.')
      } else {
        const created = await window.lanSync.createCategory(input)
        setCategories((current) => [...current, created])
        setMessage('Categoria criada.')
      }
      setCategoryEditor(null)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Falha ao salvar a categoria.')
    } finally {
      setBusy(false)
    }
  }

  const handleDeleteCategory = async (category: CategoryData) => {
    if (!window.confirm(`Excluir a categoria "${category.name}"? As anotações dentro dela ficarão sem categoria.`)) return
    setBusy(true)
    try {
      const updatedNotes = await window.lanSync.deleteCategory(category.id)
      setCategories((current) => current.filter((item) => item.id !== category.id))
      setNotes(updatedNotes)
      if (activeCategoryId === category.id) setActiveCategoryId(null)
      setMessage('Categoria excluída.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Falha ao excluir a categoria.')
    } finally {
      setBusy(false)
    }
  }

  const addressText = addresses.length > 0
    ? addresses.map((address) => `${address}:${port}`).join(', ')
    : 'nenhum IPv4 privado detectado'

  const serverTone = server.status === 'online' ? 'good' : server.status === 'error' ? 'bad' : 'neutral'
  const connectionTone = connection.status === 'connected' ? 'good' : 'neutral'

  const activeCategory = activeCategoryId ? categories.find((category) => category.id === activeCategoryId) : undefined
  const visibleCategories = activeCategoryId ? [] : categories
  const visibleNotes = notes.filter((note) => note.categoryId === (activeCategoryId ?? null))

  if (editor) {
    return (
      <main className="app-shell editor-page">
        <div className="editor-page-header">
          <button type="button" className="btn btn-ghost" onClick={closeEditor} disabled={busy}>
            <ArrowLeftIcon /> Cancelar
          </button>
          <h1>{editor.id ? 'Editar anotação' : 'Nova anotação'}</h1>
          <button type="button" className="btn btn-primary" onClick={() => void handleSaveNote()} disabled={busy}>
            Salvar
          </button>
        </div>

        <div className="editor-page-meta">
          <div className="editor-image-row">
            <label className="editor-image-picker">
              <NoteAvatar note={{ id: editor.id ?? 'new', title: editor.title, imageData: editor.imageData }} size="editor" />
              <span className="editor-image-overlay"><CameraIcon /></span>
              <input type="file" accept="image/*" onChange={(event) => void handleImageChange(event)} />
            </label>
            {editor.imageData && (
              <button type="button" className="link-button" onClick={() => setEditor({ ...editor, imageData: null })}>
                Remover imagem
              </button>
            )}
          </div>

          <div className="editor-page-fields">
            <input
              type="text"
              className="editor-title"
              placeholder="Título"
              value={editor.title}
              onChange={(event) => setEditor({ ...editor, title: event.target.value })}
              maxLength={200}
              autoFocus
            />
            <select
              className="editor-category-select"
              value={editor.categoryId ?? ''}
              onChange={(event) => setEditor({ ...editor, categoryId: event.target.value || null })}
            >
              <option value="">Sem categoria</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>{category.name}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="editor-split">
          <div className="editor-split-pane">
            <h3>Markdown</h3>
            <textarea
              className="editor-description"
              placeholder="Escreva em Markdown..."
              value={editor.description}
              onChange={(event) => setEditor({ ...editor, description: event.target.value })}
              maxLength={20000}
            />
          </div>
          <div className="editor-split-pane">
            <h3>Pré-visualização</h3>
            <div className="editor-preview">
              {editor.description.trim() ? <MarkdownPreview markdown={editor.description} /> : <p className="editor-preview-empty">Nada para mostrar ainda.</p>}
            </div>
          </div>
        </div>
      </main>
    )
  }

  return (
    <main className="app-shell">
      <header className="app-header">
        <div className="brand">
          <span className="brand-icon"><NotebookIcon /></span>
          <div>
            <h1>Anotações</h1>
            <p className="brand-subtitle">Sincronizadas via LAN</p>
          </div>
        </div>
        <div className="header-actions">
          <button type="button" className="btn btn-ghost" disabled={busy || server.status !== 'online'} onClick={() => void handlePairing()}>
            <LinkIcon /> Parear dispositivo
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void handleSync()}>
            <SyncIcon /> Sincronizar
          </button>
        </div>
      </header>

      <section className="connection-panel">
        <button type="button" className="connection-panel-toggle" onClick={() => setConnectionPanelOpen((open) => !open)}>
          <ChevronIcon className={connectionPanelOpen ? 'open' : ''} /> Conexão
        </button>
        {connectionPanelOpen && (
          <div className="connection-panel-body">
            <div className="status-pills">
              <StatusPill tone={serverTone}>Servidor: {server.status}{server.message ? ` — ${server.message}` : ''}</StatusPill>
              <StatusPill tone={connectionTone}>
                Android: {connection.status === 'connected' ? `conectado${connection.deviceName ? ` (${connection.deviceName})` : ''}` : 'desconectado'}
              </StatusPill>
              <span className="status-address">{addressText}</span>
            </div>
            <p className="status-message">{message}</p>

            {pairingCode && (
              <div className="pairing-banner" aria-live="polite">
                <span>Código de pareamento, válido por 2 minutos</span>
                <strong>{pairingCode}</strong>
                {pairingExpiry && <small>Expira às {new Date(pairingExpiry).toLocaleTimeString()}</small>}
              </div>
            )}

            <p className="network-note">A conexão usa WebSocket sem TLS e deve ficar restrita a uma rede local confiável.</p>
          </div>
        )}
      </section>

      <section className="notes-section">
        <div className="notes-toolbar">
          {activeCategory ? (
            <button type="button" className="btn btn-ghost" onClick={() => setActiveCategoryId(null)}>
              <ArrowLeftIcon /> Voltar
            </button>
          ) : (
            <h2>Minhas anotações <span className="count-badge">{notes.length}</span></h2>
          )}
          {activeCategory && (
            <h2 className="category-title"><CategoryBadge category={activeCategory} size="header" /> {activeCategory.name}</h2>
          )}
          <div className="notes-toolbar-actions">
            {!activeCategory && (
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={openNewCategory}>
                <PlusIcon /> Nova categoria
              </button>
            )}
            <button type="button" className="btn btn-primary" disabled={busy} onClick={openNewNote}>
              <PlusIcon /> Nova anotação
            </button>
          </div>
        </div>

        {visibleCategories.length === 0 && visibleNotes.length === 0 ? (
          <div className="empty-state">
            <span className="empty-state-icon"><NotebookIcon /></span>
            <p>{activeCategory ? 'Nenhuma anotação nesta categoria ainda.' : 'Nenhuma anotação ou categoria ainda.'}</p>
            <button type="button" className="btn btn-primary" onClick={openNewNote}>
              <PlusIcon /> Criar a primeira
            </button>
          </div>
        ) : (
          <div className="notes-grid">
            {visibleCategories.map((category) => (
              <article key={category.id} className="category-card" onClick={() => setActiveCategoryId(category.id)}>
                <div className="note-card-top">
                  <CategoryBadge category={category} size="card" />
                  <div className="note-card-menu">
                    <button
                      type="button"
                      className="icon-btn"
                      title="Editar"
                      onClick={(event) => { event.stopPropagation(); openEditCategory(category) }}
                      disabled={busy}
                    >
                      <PencilIcon />
                    </button>
                    <button
                      type="button"
                      className="icon-btn danger"
                      title="Excluir"
                      onClick={(event) => { event.stopPropagation(); void handleDeleteCategory(category) }}
                      disabled={busy}
                    >
                      <TrashIcon />
                    </button>
                  </div>
                </div>
                <h3>{category.name}</h3>
                <div className="note-card-footer">
                  {notes.filter((note) => note.categoryId === category.id).length} anotação(ões)
                </div>
              </article>
            ))}
            {visibleNotes.map((note) => (
              <article key={note.id} className="note-card" onClick={() => openEditNote(note)}>
                <div className="note-card-top">
                  <NoteAvatar note={note} size="card" />
                  <div className="note-card-menu">
                    <button
                      type="button"
                      className="icon-btn"
                      title="Editar"
                      onClick={(event) => { event.stopPropagation(); openEditNote(note) }}
                      disabled={busy}
                    >
                      <PencilIcon />
                    </button>
                    <button
                      type="button"
                      className="icon-btn danger"
                      title="Excluir"
                      onClick={(event) => { event.stopPropagation(); void handleDeleteNote(note) }}
                      disabled={busy}
                    >
                      <TrashIcon />
                    </button>
                  </div>
                </div>
                <h3>{note.title}</h3>
                <div className="note-card-preview">
                  <MarkdownPreview markdown={note.description} />
                </div>
                <div className="note-card-footer">Atualizada {formatRelativeTime(note.updatedAt)}</div>
              </article>
            ))}
          </div>
        )}
      </section>

      {categoryEditor && (
        <div className="editor-overlay" role="dialog" aria-modal="true" onClick={closeCategoryEditor}>
          <div className="editor-panel category-editor-panel" onClick={(event) => event.stopPropagation()}>
            <div className="editor-panel-header">
              <h2>{categoryEditor.id ? 'Editar categoria' : 'Nova categoria'}</h2>
              <button type="button" className="icon-btn" onClick={closeCategoryEditor} title="Fechar">
                <CloseIcon />
              </button>
            </div>

            <div className="editor-image-row">
              <label className="editor-image-picker square">
                <CategoryBadge category={categoryEditor} size="editor" />
                <span className="editor-image-overlay"><CameraIcon /></span>
                <input type="file" accept="image/*" onChange={(event) => void handleCategoryImageChange(event)} />
              </label>
              {categoryEditor.imageData && (
                <button type="button" className="link-button" onClick={() => setCategoryEditor({ ...categoryEditor, imageData: null })}>
                  Remover imagem
                </button>
              )}
            </div>

            <input
              type="text"
              className="editor-title"
              placeholder="Nome da categoria"
              value={categoryEditor.name}
              onChange={(event) => setCategoryEditor({ ...categoryEditor, name: event.target.value })}
              maxLength={80}
              autoFocus
            />

            <div className="icon-picker">
              {CATEGORY_ICONS.map((icon) => (
                <button
                  key={icon}
                  type="button"
                  className={`icon-picker-option ${categoryEditor.icon === icon ? 'selected' : ''}`}
                  onClick={() => setCategoryEditor({ ...categoryEditor, icon })}
                  title={icon}
                >
                  <CategoryIconView icon={icon} />
                </button>
              ))}
            </div>

            <div className="editor-actions">
              <button type="button" className="btn btn-ghost" onClick={closeCategoryEditor} disabled={busy}>Cancelar</button>
              <button type="button" className="btn btn-primary" onClick={() => void handleSaveCategory()} disabled={busy}>Salvar</button>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}
