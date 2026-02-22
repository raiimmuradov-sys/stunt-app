import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'

type Lang = 'ru' | 'en' | 'tr'

type StunterVideo = {
  url: string
  publicId: string
  thumbnail: string
}

type Stunter = {
  id: string
  name: string
  city: string
  skill: string
  bio?: string
  isVerified?: boolean
  phone: string
  photoUrl?: string
  photoPosY?: number
  reelUrl?: string
  videos?: StunterVideo[]
  rating?: number
  status: 'active' | 'busy'
  boostedUntil?: number
  pinned?: boolean
  createdAt: number
}

type ProjectFolder = {
  id: string
  name: string
  memberIds: string[]
}

type EliteIdPayload = {
  id: string
  name: string
  memberIds: string[]
}

const STORAGE_KEY = 'stunt-simple:stunters:v1'
const LANG_KEY = 'stunt-simple:lang:v1'
const PROJECTS_KEY = 'stunt-simple:projects:v1'
const BOSS_PROJECT_KEY = 'stunt-simple:boss-project:v1'

function safeJsonParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function clamp0to100(value: number) {
  if (Number.isNaN(value)) return 50
  return Math.max(0, Math.min(100, value))
}

function withStableCacheBust(url: string) {
  if (!url) return url
  const sep = url.includes('?') ? '&' : '?'
  return `${url}${sep}v=1`
}

function newId(prefix: string) {
  return `${prefix}_${Math.random().toString(16).slice(2)}_${Date.now().toString(16)}`
}

function encodeEliteId(payload: EliteIdPayload) {
  try {
    const json = JSON.stringify(payload)
    const bytes = new TextEncoder().encode(json)
    let bin = ''
    bytes.forEach((b) => {
      bin += String.fromCharCode(b)
    })
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
  } catch {
    return ''
  }
}

function decodeEliteId(token: string): EliteIdPayload | null {
  try {
    const b64 = token.replace(/-/g, '+').replace(/_/g, '/')
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4))
    const bin = atob(b64 + pad)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)
    const json = new TextDecoder().decode(bytes)
    const parsed = JSON.parse(json) as Partial<EliteIdPayload>
    const id = typeof parsed.id === 'string' ? parsed.id : ''
    const name = typeof parsed.name === 'string' ? parsed.name : ''
    const memberIds = Array.isArray(parsed.memberIds) ? parsed.memberIds.filter((x) => typeof x === 'string') : []
    if (!id || !name) return null
    return { id, name, memberIds }
  } catch {
    return null
  }
}

function parseStunters(raw: unknown): Stunter[] {
  if (!Array.isArray(raw)) return []
  const out: Stunter[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const obj = item as Record<string, unknown>
    const id = String(obj.id ?? '').trim()
    const name = String(obj.name ?? '').trim()
    const city = String(obj.city ?? '').trim()
    const skill = String(obj.skill ?? '').trim()
    const phone = String(obj.phone ?? '').trim()
    const statusRaw = String(obj.status ?? 'active')
    const status: 'active' | 'busy' = statusRaw === 'busy' ? 'busy' : 'active'
    const createdAtNum = Number(obj.createdAt ?? Date.now())
    if (!id || !name) continue

    const videosRaw = Array.isArray(obj.videos) ? obj.videos : []
    const videos: StunterVideo[] = videosRaw
      .map((v) => {
        if (!v || typeof v !== 'object') return null
        const vv = v as Record<string, unknown>
        const url = String(vv.url ?? '')
        const publicId = String(vv.publicId ?? '')
        const thumbnail = String(vv.thumbnail ?? '')
        if (!url || !publicId) return null
        return { url, publicId, thumbnail }
      })
      .filter(Boolean) as StunterVideo[]

    out.push({
      id,
      name,
      city,
      skill,
      phone,
      status,
      createdAt: Number.isFinite(createdAtNum) ? createdAtNum : Date.now(),
      bio: typeof obj.bio === 'string' ? obj.bio : undefined,
      isVerified: Boolean(obj.isVerified),
      photoUrl: typeof obj.photoUrl === 'string' ? obj.photoUrl : undefined,
      photoPosY: typeof obj.photoPosY === 'number' ? obj.photoPosY : undefined,
      reelUrl: typeof obj.reelUrl === 'string' ? obj.reelUrl : undefined,
      rating: typeof obj.rating === 'number' ? obj.rating : undefined,
      pinned: Boolean(obj.pinned),
      boostedUntil: typeof obj.boostedUntil === 'number' ? obj.boostedUntil : undefined,
      videos: videos.length ? videos : undefined,
    })
  }
  return out
}

function GlassPanel({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={className ?? ''}
      style={{
        border: '0.5px solid rgba(251, 191, 36, 0.18)',
        boxShadow: '0 0 34px rgba(251, 191, 36, 0.08)',
        backdropFilter: 'blur(22px)',
        WebkitBackdropFilter: 'blur(22px)',
      }}
    >
      {children}
    </div>
  )
}

function Modal({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
      <button type="button" className="absolute inset-0 bg-black/70" onClick={onClose} aria-label="close" />
      <div className="relative z-10 w-full max-w-3xl overflow-hidden rounded-3xl border border-zinc-800/80 bg-black/60 p-4 text-white backdrop-blur-xl">
        {children}
      </div>
    </div>
  )
}

function SharedElementOverlay({ active }: { active: boolean }) {
  if (!active) return null
  return <div className="pointer-events-none fixed inset-0 z-[9998]" />
}

function EliteDeepDiveModal({ open, stunter, onClose }: { open: boolean; stunter: Stunter | null; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-xs font-black tracking-[0.35em] text-amber-200/80">ELITE ID</div>
          <div className="mt-2 text-xl font-black tracking-wide text-zinc-100">{stunter?.name ?? ''}</div>
          <div className="mt-1 text-xs font-semibold tracking-[0.18em] text-zinc-400">{[stunter?.city ?? '', stunter?.skill ?? ''].filter(Boolean).join(' • ')}</div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-11 items-center justify-center rounded-2xl bg-black/30 px-5 text-xs font-black tracking-[0.18em] text-amber-100"
          style={{ border: '0.5px solid rgba(251, 191, 36, 0.35)' }}
        >
          ✕
        </button>
      </div>

      {stunter?.photoUrl ? (
        <div
          className="mt-4 h-56 w-full overflow-hidden rounded-3xl"
          style={{
            backgroundImage: `url(${withStableCacheBust(stunter.photoUrl)})`,
            backgroundSize: 'cover',
            backgroundPosition: `50% ${clamp0to100(stunter.photoPosY ?? 50)}%`,
          }}
        />
      ) : (
        <div
          className="mt-4 h-56 w-full rounded-3xl"
          style={{ backgroundImage: 'linear-gradient(135deg, rgba(252,246,186,0.10), rgba(0,0,0,0.92))' }}
        />
      )}

      {stunter?.bio ? <div className="mt-4 text-sm font-semibold text-zinc-200">{stunter.bio}</div> : null}
    </Modal>
  )
}

const BossDraftInput = memo(function BossDraftInput({
  initialValue,
  onCommit,
  placeholder,
}: {
  initialValue: string
  onCommit: (value: string) => void
  placeholder?: string
}) {
  const [value, setValue] = useState(initialValue)
  const valueRef = useRef(value)

  useEffect(() => {
    setValue(initialValue)
    valueRef.current = initialValue
  }, [initialValue])

  return (
    <input
      value={value}
      onChange={(e) => {
        setValue(e.target.value)
        valueRef.current = e.target.value
      }}
      onBlur={() => {
        if (valueRef.current !== initialValue) onCommit(valueRef.current)
      }}
      placeholder={placeholder}
      className="relative z-[1000] h-12 w-full rounded-2xl border border-zinc-800/70 bg-black/30 px-4 text-sm font-semibold text-zinc-100 placeholder:text-zinc-500 caret-white outline-none focus:border-amber-300/40 focus:ring-2 focus:ring-amber-200/20"
      style={{ pointerEvents: 'auto' }}
    />
  )
})

function useLang(): [Lang, (v: Lang) => void] {
  const [lang, setLang] = useState<Lang>(() => {
    const raw = localStorage.getItem(LANG_KEY)
    return raw === 'tr' || raw === 'en' || raw === 'ru' ? raw : 'ru'
  })

  useEffect(() => {
    localStorage.setItem(LANG_KEY, lang)
  }, [lang])

  return [lang, setLang]
}

const translations: Record<Lang, Record<string, string>> = {
  ru: {
    feed: 'Лента',
    admin: 'Админ',
    boss: 'BOSS',
    projects: 'Проекты',
    projectFolders: 'ПАПКИ ПРОЕКТОВ',
    teamView: 'КОМАНДА',
    newProject: 'НОВЫЙ ПРОЕКТ',
    projectNameExample: 'Например: John Wick 5 / Car Chase',
    createProject: 'СОЗДАТЬ',
    noProjectsCreatedYet: 'Проекты пока не созданы.',
    projectName: 'Название проекта',
    membersCount: 'УЧАСТНИКИ',
    rename: 'ПЕРЕИМЕНОВАТЬ',
    cancel: 'ОТМЕНА',
    save: 'СОХРАНИТЬ',
    deleteProject: 'УДАЛИТЬ',
    projectFoldersHint: 'Создайте проект, затем добавьте каскадёров через их профили.',
    open: 'ОТКРЫТЬ',
    close: 'ЗАКРЫТЬ',
    back: 'НАЗАД',
    publicLink: 'ПУБЛИЧНАЯ ССЫЛКА',
    presentationMode: 'РЕЖИМ ПРЕЗЕНТАЦИИ',
    emptyProject: 'Проект пуст.',
  },
  tr: {
    feed: 'Akış',
    admin: 'Admin',
    boss: 'BOSS',
    projects: 'Projeler',
    projectFolders: 'PROJE KLASÖRLERİ',
    teamView: 'EKİP',
    newProject: 'YENİ PROJE',
    projectNameExample: 'Örn: John Wick 5 / Araba Takibi',
    createProject: 'OLUŞTUR',
    noProjectsCreatedYet: 'Henüz proje oluşturulmadı.',
    projectName: 'Proje adı',
    membersCount: 'ÜYELER',
    rename: 'YENİDEN ADLANDIR',
    cancel: 'İPTAL',
    save: 'KAYDET',
    deleteProject: 'SİL',
    projectFoldersHint: 'Bir proje oluşturun, sonra dublörleri profillerinden ekleyin.',
    open: 'AÇ',
    close: 'KAPAT',
    back: 'GERİ',
    publicLink: 'GENEL BAĞLANTI',
    presentationMode: 'SUNUM MODU',
    emptyProject: 'Proje boş.',
  },
  en: {
    feed: 'Feed',
    admin: 'Admin',
    boss: 'BOSS',
    projects: 'Projects',
    projectFolders: 'Project folders',
    teamView: 'Team',
    newProject: 'New project',
    projectNameExample: 'e.g. Project',
    createProject: 'Create',
    noProjectsCreatedYet: 'No projects created yet.',
    projectName: 'Project name',
    membersCount: 'Members',
    rename: 'Rename',
    cancel: 'Cancel',
    save: 'Save',
    deleteProject: 'Delete',
    projectFoldersHint: 'Create a project, then add stunters via their profiles.',
    open: 'Open',
    close: 'Close',
    back: 'Back',
    publicLink: 'Public link',
    presentationMode: 'Presentation mode',
    emptyProject: 'Empty project.',
  },
}

function AdminProjectsPanel({
  t,
  projects,
  setProjects,
  selectedProjectId,
  setSelectedProjectId,
}: {
  t: Record<string, string>
  projects: ProjectFolder[]
  setProjects: (next: ProjectFolder[]) => void
  selectedProjectId: string
  setSelectedProjectId: (id: string) => void
}) {
  const [newProjectName, setNewProjectName] = useState('')
  const [renamingId, setRenamingId] = useState<string>('')
  const [renamingValue, setRenamingValue] = useState<string>('')

  const create = () => {
    const name = newProjectName.trim()
    if (!name) return
    const next: ProjectFolder = { id: newId('proj'), name, memberIds: [] }
    const updated = [next, ...projects]
    setProjects(updated)
    setSelectedProjectId(next.id)
    setNewProjectName('')
  }

  const startRename = (p: ProjectFolder) => {
    setRenamingId(p.id)
    setRenamingValue(p.name)
  }

  const cancelRename = () => {
    setRenamingId('')
    setRenamingValue('')
  }

  const commitRename = () => {
    const name = renamingValue.trim()
    if (!renamingId || !name) return
    const updated = projects.map((p) => (p.id === renamingId ? { ...p, name } : p))
    setProjects(updated)
    cancelRename()
  }

  const remove = (id: string) => {
    const updated = projects.filter((p) => p.id !== id)
    setProjects(updated)
    if (selectedProjectId === id) setSelectedProjectId(updated[0]?.id ?? '')
    if (renamingId === id) cancelRename()
  }

  return (
    <GlassPanel className="relative z-[1000] pointer-events-auto overflow-hidden rounded-3xl p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="text-[10px] font-black tracking-[0.35em] text-amber-200/80">{t.projectFolders}</div>
        <div className="text-[11px] font-semibold tracking-[0.18em] text-zinc-300/80">{projects.length}</div>
      </div>

      <div className="mt-3 rounded-3xl border border-zinc-800/70 bg-black/20 p-3" style={{ borderColor: 'rgba(251, 191, 36, 0.14)' }}>
        <div className="text-[10px] font-black tracking-[0.35em] text-zinc-200/90">{t.newProject}</div>
        <div className="mt-2 grid grid-cols-1 gap-2">
          <BossDraftInput initialValue={newProjectName} onCommit={setNewProjectName} placeholder={t.projectNameExample} />
          <button
            type="button"
            onClick={create}
            className="relative z-[1000] pointer-events-auto h-11 w-full rounded-2xl bg-amber-300/10 text-[10px] font-black tracking-[0.22em] text-amber-100"
            style={{ border: '0.5px solid rgba(251, 191, 36, 0.22)' }}
          >
            {t.createProject}
          </button>
        </div>
      </div>

      <div className="mt-3 rounded-3xl bg-black/20 p-3 text-xs font-semibold text-zinc-200" style={{ border: '0.5px solid rgba(56, 189, 248, 0.22)' }}>
        {t.projectFoldersHint}
      </div>

      <div className="mt-3 space-y-2">
        {projects.length ? (
          projects.map((p) => {
            const selected = p.id === selectedProjectId
            const isRenaming = p.id === renamingId

            return (
              <div key={p.id} className={selected ? 'rounded-3xl bg-amber-300/10 p-3' : 'rounded-3xl bg-black/15 p-3'} style={{ border: '0.5px solid rgba(251, 191, 36, 0.12)' }}>
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedProjectId(p.id)}
                    className="text-left"
                  >
                    <div className="text-sm font-black tracking-wide text-zinc-100">{p.name}</div>
                    <div className="mt-1 text-[10px] font-semibold tracking-[0.18em] text-zinc-400">
                      {t.membersCount}: {p.memberIds.length}
                    </div>
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => (isRenaming ? cancelRename() : startRename(p))}
                      className="inline-flex h-10 items-center justify-center rounded-2xl bg-black/25 px-4 text-[10px] font-black tracking-[0.18em] text-sky-100"
                      style={{ border: '0.5px solid rgba(56, 189, 248, 0.22)' }}
                    >
                      {t.rename}
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(p.id)}
                      className="inline-flex h-10 items-center justify-center rounded-2xl bg-black/25 px-4 text-[10px] font-black tracking-[0.18em] text-amber-100"
                      style={{ border: '0.5px solid rgba(251, 191, 36, 0.22)' }}
                    >
                      {t.deleteProject}
                    </button>
                  </div>
                </div>

                {isRenaming ? (
                  <div className="mt-2 grid grid-cols-1 gap-2">
                    <BossDraftInput initialValue={renamingValue} onCommit={setRenamingValue} placeholder={t.projectName} />
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={commitRename}
                        className="h-11 w-full rounded-2xl bg-amber-300/10 text-[10px] font-black tracking-[0.22em] text-amber-100"
                        style={{ border: '0.5px solid rgba(251, 191, 36, 0.22)' }}
                      >
                        {t.save}
                      </button>
                      <button
                        type="button"
                        onClick={cancelRename}
                        className="h-11 w-full rounded-2xl bg-black/20 text-[10px] font-black tracking-[0.22em] text-zinc-200"
                        style={{ border: '0.5px solid rgba(255, 255, 255, 0.12)' }}
                      >
                        {t.cancel}
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            )
          })
        ) : (
          <div className="rounded-3xl bg-black/20 p-4 text-sm font-semibold text-zinc-300" style={{ border: '0.5px solid rgba(251, 191, 36, 0.12)' }}>
            {t.noProjectsCreatedYet}
          </div>
        )}
      </div>
    </GlassPanel>
  )
}

function PresentPage({ t, projects }: { t: Record<string, string>; projects: ProjectFolder[] }) {
  const nav = useNavigate()
  const params = useParams()
  const token = String(params.token ?? '')
  const decoded = useMemo(() => decodeEliteId(token), [token])
  const project = useMemo(() => projects.find((p) => p.id === decoded?.id) ?? null, [decoded?.id, projects])

  return (
    <div className="min-h-screen text-white">
      <div className="mx-auto w-full max-w-5xl px-4 pb-24 pt-5">
        <GlassPanel className="relative mb-4 overflow-hidden rounded-3xl px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => nav('/admin')}
              className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl bg-black/30 px-5 text-xs font-black tracking-[0.18em] text-amber-100"
              style={{ border: '0.5px solid rgba(251, 191, 36, 0.55)', boxShadow: '0 0 22px rgba(251, 191, 36, 0.10)' }}
            >
              <span aria-hidden="true" className="text-base leading-none">
                ←
              </span>
              <span>{t.back}</span>
            </button>
          </div>
        </GlassPanel>

        <GlassPanel className="relative overflow-hidden rounded-3xl p-4">
          <div className="text-[10px] font-black tracking-[0.35em] text-amber-200/80">ELITE ID</div>
          <div className="mt-2 text-xl font-black tracking-wide text-zinc-100">{decoded?.name ?? ''}</div>
          <div className="mt-2 text-sm font-semibold text-zinc-300">{project?.name ?? ''}</div>
        </GlassPanel>
      </div>
    </div>
  )
}

export default function AppRebuilt() {
  const location = useLocation()
  const nav = useNavigate()
  const isAdminRoute = location.pathname.startsWith('/admin')

  const [lang, setLang] = useLang()
  const t = translations[lang]

  const [stunters, setStunters] = useState<Stunter[]>(() => {
    const raw = safeJsonParse<unknown>(localStorage.getItem(STORAGE_KEY), [])
    return parseStunters(raw)
  })

  const addDummyStunter = useCallback(() => {
    const next: Stunter = {
      id: newId('stunter'),
      name: 'New Stunter',
      city: '—',
      skill: '—',
      phone: '—',
      status: 'active',
      createdAt: Date.now(),
    }
    setStunters((prev) => [next, ...prev])
  }, [])

  const [projects, setProjects] = useState<ProjectFolder[]>(() => {
    const raw = safeJsonParse<unknown>(localStorage.getItem(PROJECTS_KEY), [])
    if (!Array.isArray(raw)) return []
    return raw
      .map((p) => {
        if (!p || typeof p !== 'object') return null
        const pp = p as Record<string, unknown>
        const id = String(pp.id ?? '')
        const name = String(pp.name ?? '')
        const memberIds = Array.isArray(pp.memberIds) ? pp.memberIds.filter((x) => typeof x === 'string') : []
        if (!id || !name) return null
        return { id, name, memberIds }
      })
      .filter(Boolean) as ProjectFolder[]
  })

  const [selectedProjectId, setSelectedProjectId] = useState<string>(() => {
    const raw = String(localStorage.getItem(BOSS_PROJECT_KEY) ?? '')
    return raw
  })

  useEffect(() => {
    localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects))
  }, [projects])

  useEffect(() => {
    localStorage.setItem(BOSS_PROJECT_KEY, selectedProjectId)
  }, [selectedProjectId])

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stunters))
  }, [stunters])

  const selectedProject = useMemo(() => projects.find((p) => p.id === selectedProjectId) ?? null, [projects, selectedProjectId])
  const selectedMembers = useMemo(() => {
    if (!selectedProject) return []
    const idSet = new Set(selectedProject.memberIds)
    return stunters.filter((s) => idSet.has(s.id))
  }, [selectedProject, stunters])

  const [deepDiveOpen, setDeepDiveOpen] = useState(false)
  const [deepDiveStunter, setDeepDiveStunter] = useState<Stunter | null>(null)

  const openDeepDive = useCallback((s: Stunter) => {
    setDeepDiveStunter(s)
    setDeepDiveOpen(true)
  }, [])

  const closeDeepDive = useCallback(() => {
    setDeepDiveOpen(false)
    window.setTimeout(() => setDeepDiveStunter(null), 120)
  }, [])

  const publicLink = useMemo(() => {
    if (!selectedProject) return ''
    const token = encodeEliteId({ id: selectedProject.id, name: selectedProject.name, memberIds: selectedProject.memberIds })
    if (!token) return ''
    return `${window.location.origin}/present/${token}`
  }, [selectedProject])

  const topBar = (
    <GlassPanel className="relative mb-4 overflow-hidden rounded-3xl px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => nav('/')}
            className="inline-flex h-12 items-center justify-center rounded-2xl bg-black/30 px-5 text-xs font-black tracking-[0.18em] text-amber-100"
            style={{ border: '0.5px solid rgba(251, 191, 36, 0.35)' }}
          >
            {t.feed}
          </button>
          <button
            type="button"
            onClick={() => nav('/admin')}
            className="inline-flex h-12 items-center justify-center rounded-2xl bg-black/30 px-5 text-xs font-black tracking-[0.18em] text-sky-100"
            style={{ border: '0.5px solid rgba(56, 189, 248, 0.32)' }}
          >
            {t.admin}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setLang('ru')}
            className={lang === 'ru' ? 'h-12 rounded-2xl bg-amber-300/10 px-4 text-xs font-black tracking-[0.18em] text-amber-100' : 'h-12 rounded-2xl bg-black/25 px-4 text-xs font-black tracking-[0.18em] text-zinc-300'}
            style={{ border: '0.5px solid rgba(251, 191, 36, 0.22)' }}
          >
            RU
          </button>
          <button
            type="button"
            onClick={() => setLang('tr')}
            className={lang === 'tr' ? 'h-12 rounded-2xl bg-amber-300/10 px-4 text-xs font-black tracking-[0.18em] text-amber-100' : 'h-12 rounded-2xl bg-black/25 px-4 text-xs font-black tracking-[0.18em] text-zinc-300'}
            style={{ border: '0.5px solid rgba(251, 191, 36, 0.22)' }}
          >
            TR
          </button>
        </div>
      </div>
    </GlassPanel>
  )

  const FeedPage = (
    <div className="grid grid-cols-1 gap-4">
      <GlassPanel className="relative overflow-hidden rounded-3xl p-4">
        <div className="text-[10px] font-black tracking-[0.35em] text-amber-200/80">{t.feed}</div>
        <div className="mt-3">
          <button
            type="button"
            onClick={addDummyStunter}
            className="inline-flex h-11 items-center justify-center rounded-2xl bg-black/30 px-5 text-xs font-black tracking-[0.18em] text-amber-100"
            style={{ border: '0.5px solid rgba(251, 191, 36, 0.35)' }}
          >
            +
          </button>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {stunters.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => openDeepDive(s)}
              className="overflow-hidden rounded-3xl bg-black/20 text-left"
              style={{ border: '0.5px solid rgba(251, 191, 36, 0.14)' }}
            >
              {s.photoUrl ? (
                <div
                  className="h-28 w-full"
                  style={{
                    backgroundImage: `url(${withStableCacheBust(s.photoUrl)})`,
                    backgroundSize: 'cover',
                    backgroundPosition: `50% ${clamp0to100(s.photoPosY ?? 50)}%`,
                  }}
                />
              ) : (
                <div className="h-28 w-full" style={{ backgroundImage: 'linear-gradient(135deg, rgba(252,246,186,0.10), rgba(0,0,0,0.92))' }} />
              )}
              <div className="px-3 pb-3 pt-2">
                <div className="truncate text-xs font-black tracking-[0.12em] text-zinc-100">{s.name}</div>
                <div className="mt-1 truncate text-[10px] font-semibold tracking-[0.16em] text-zinc-400">{s.city}</div>
              </div>
            </button>
          ))}
        </div>
      </GlassPanel>
    </div>
  )

  const AdminPage = (
    <div className="grid grid-cols-1 gap-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <AdminProjectsPanel
          t={t}
          projects={projects}
          setProjects={setProjects}
          selectedProjectId={selectedProjectId}
          setSelectedProjectId={setSelectedProjectId}
        />

        <GlassPanel className="relative overflow-hidden rounded-3xl p-4">
          <div className="text-[10px] font-black tracking-[0.35em] text-sky-200/80">ELITE ID</div>
          <div className="mt-3 space-y-2">
            <div className="rounded-3xl bg-black/20 p-3" style={{ border: '0.5px solid rgba(56, 189, 248, 0.22)' }}>
              <div className="text-[10px] font-black tracking-[0.35em] text-zinc-200/90">{t.publicLink}</div>
              <div className="mt-2 break-all text-xs font-semibold text-zinc-200/90">{publicLink || '—'}</div>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    if (!publicLink) return
                    try {
                      await navigator.clipboard.writeText(publicLink)
                    } catch {
                      // ignore
                    }
                  }}
                  disabled={!publicLink}
                  className="inline-flex h-11 items-center justify-center rounded-2xl bg-black/30 px-5 text-xs font-black tracking-[0.18em] text-amber-100 disabled:opacity-60"
                  style={{ border: '0.5px solid rgba(251, 191, 36, 0.35)' }}
                >
                  {t.open}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!publicLink) return
                    const token = publicLink.split('/present/')[1] ?? ''
                    if (!token) return
                    nav(`/present/${token}`)
                  }}
                  disabled={!publicLink}
                  className="inline-flex h-11 items-center justify-center rounded-2xl bg-black/30 px-5 text-xs font-black tracking-[0.18em] text-sky-100 disabled:opacity-60"
                  style={{ border: '0.5px solid rgba(56, 189, 248, 0.32)' }}
                >
                  {t.presentationMode}
                </button>
              </div>
            </div>

            <div className="rounded-3xl bg-black/15 p-3" style={{ border: '0.5px solid rgba(251, 191, 36, 0.12)' }}>
              <div className="text-[10px] font-black tracking-[0.35em] text-amber-200/80">{t.teamView}</div>
              {selectedProject ? (
                selectedMembers.length ? (
                  <div className="mt-3 grid grid-cols-1 gap-2">
                    {selectedMembers.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => openDeepDive(m)}
                        className="rounded-3xl bg-black/20 p-3 text-left"
                        style={{ border: '0.5px solid rgba(251, 191, 36, 0.14)' }}
                      >
                        <div className="text-sm font-black tracking-wide text-zinc-100">{m.name}</div>
                        <div className="mt-1 text-[10px] font-semibold tracking-[0.18em] text-zinc-400">{[m.city, m.skill].filter(Boolean).join(' • ')}</div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="mt-3 text-sm font-semibold text-zinc-300">{t.emptyProject}</div>
                )
              ) : (
                <div className="mt-3 text-sm font-semibold text-zinc-400">—</div>
              )}
            </div>
          </div>
        </GlassPanel>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen text-white">
      <div className="pointer-events-none fixed inset-0 -z-10">
        <div className="absolute inset-0 bg-[#07080a]" />
        {isAdminRoute ? (
          <>
            <div
              className="absolute inset-0 opacity-[0.08]"
              style={{
                backgroundImage:
                  'linear-gradient(rgba(56,189,248,0.22) 1px, transparent 1px), linear-gradient(90deg, rgba(56,189,248,0.16) 1px, transparent 1px)',
                backgroundSize: '64px 64px',
              }}
            />
          </>
        ) : null}
      </div>

      <div className="mx-auto w-full max-w-5xl px-4 pb-24 pt-3">
        {topBar}
        <Routes>
          <Route path="/" element={FeedPage} />
          <Route path="/admin" element={AdminPage} />
          <Route path="/present/:token" element={<PresentPage t={t} projects={projects} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>

      <SharedElementOverlay active={deepDiveOpen} />
      <EliteDeepDiveModal open={deepDiveOpen} stunter={deepDiveStunter} onClose={closeDeepDive} />
    </div>
  )
}
