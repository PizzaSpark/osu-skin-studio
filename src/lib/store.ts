import { create } from 'zustand'
import { toast } from 'sonner'
import { deleteSkin, loadAll, saveSkin } from './idb'
import { emptySkin, isAudio, isImage, keyOf, makeSkin, norm, type Skin, type SkinFile } from './skin'
import { loadZipInWorker } from './unzip'

export type Tab = 'assets' | 'settings' | 'mixer' | 'check'

export interface Progress {
  title: string
  detail?: string
  /** 0..1; undefined = indeterminate */
  value?: number
}

interface History {
  past: Skin[]
  future: Skin[]
}

interface State {
  ready: boolean
  library: Skin[]
  activeId: string | null
  history: Record<string, History>
  tab: Tab
  /** Selected element (lower-case element name) in the asset browser. */
  selected: string | null
  /** When set, the live preview shows this skin instead of the active one (mixer draft). */
  previewOverride: Skin | null
  busy: string | null
  progress: Progress | null

  init(): Promise<void>
  setTab(t: Tab): void
  select(el: string | null): void
  setActive(id: string): void
  addSkins(skins: Skin[], activate?: boolean): void
  /** Replace the active skin with an edited version (undoable). */
  update(next: Skin, label?: string): void
  updateById(id: string, next: Skin): void
  undo(): void
  redo(): void
  remove(id: string): void
  rename(id: string, name: string): void
  setPreviewOverride(s: Skin | null): void
  setBusy(msg: string | null): void
  setProgress(p: Progress | null): void
}

const MAX_HISTORY = 40
const saveTimers = new Map<string, number>()
function persist(skin: Skin) {
  clearTimeout(saveTimers.get(skin.id))
  saveTimers.set(
    skin.id,
    window.setTimeout(() => {
      saveSkin(skin).catch((e) => console.warn('Could not save skin locally', e))
    }, 600),
  )
}

export const useStore = create<State>((set, get) => ({
  ready: false,
  library: [],
  activeId: null,
  history: {},
  tab: 'assets',
  selected: null,
  previewOverride: null,
  busy: null,
  progress: null,

  async init() {
    try {
      const loaded = await loadAll((done, total, name) =>
        set({ progress: total ? { title: 'Opening your skin library', detail: `${name} (${Math.min(done + 1, total)} of ${total})`, value: done / total } : null }),
      )
      // Keep anything imported while the library was still loading.
      const current = get().library
      const skins = [...loaded.filter((s) => !current.some((c) => c.id === s.id)), ...current]
      const last = localStorage.getItem('activeSkin')
      set({ library: skins, activeId: get().activeId ?? skins.find((s) => s.id === last)?.id ?? skins[0]?.id ?? null, ready: true, progress: null })
    } catch {
      set({ ready: true, progress: null })
    }
  },
  setTab: (tab) => set({ tab, previewOverride: tab === 'mixer' ? get().previewOverride : null }),
  select: (selected) => set({ selected }),
  setActive(id) {
    localStorage.setItem('activeSkin', id)
    set({ activeId: id, selected: null })
  },
  addSkins(skins, activate = true) {
    if (!skins.length) return
    set((s) => ({ library: [...s.library, ...skins] }))
    skins.forEach(persist)
    if (activate) get().setActive(skins[skins.length - 1].id)
  },
  update(next) {
    const { library, history } = get()
    const prev = library.find((s) => s.id === next.id)
    if (!prev) return
    const h = history[next.id] ?? { past: [], future: [] }
    set({
      library: library.map((s) => (s.id === next.id ? next : s)),
      history: { ...history, [next.id]: { past: [...h.past, prev].slice(-MAX_HISTORY), future: [] } },
    })
    persist(next)
  },
  updateById(id, next) {
    set((s) => ({ library: s.library.map((x) => (x.id === id ? next : x)) }))
    persist(next)
  },
  undo() {
    const { activeId, history, library } = get()
    if (!activeId) return
    const h = history[activeId]
    const cur = library.find((s) => s.id === activeId)
    if (!h?.past.length || !cur) return
    const prev = h.past[h.past.length - 1]
    set({
      library: library.map((s) => (s.id === activeId ? { ...prev, rev: cur.rev + 1 } : s)),
      history: { ...history, [activeId]: { past: h.past.slice(0, -1), future: [cur, ...h.future] } },
    })
    persist(prev)
  },
  redo() {
    const { activeId, history, library } = get()
    if (!activeId) return
    const h = history[activeId]
    const cur = library.find((s) => s.id === activeId)
    if (!h?.future.length || !cur) return
    const next = h.future[0]
    set({
      library: library.map((s) => (s.id === activeId ? { ...next, rev: cur.rev + 1 } : s)),
      history: { ...history, [activeId]: { past: [...h.past, cur], future: h.future.slice(1) } },
    })
    persist(next)
  },
  remove(id) {
    const { library, activeId } = get()
    const rest = library.filter((s) => s.id !== id)
    set({ library: rest, activeId: activeId === id ? (rest[0]?.id ?? null) : activeId })
    deleteSkin(id)
  },
  rename(id, name) {
    const s = get().library.find((x) => x.id === id)
    if (!s) return
    const next = { ...s, name }
    get().updateById(id, next)
  },
  setPreviewOverride: (previewOverride) => set({ previewOverride }),
  setBusy: (busy) => set({ busy }),
  setProgress: (progress) => set({ progress }),
}))

export function useActive(): Skin | undefined {
  return useStore((s) => s.library.find((x) => x.id === s.activeId))
}

// ---------- importing ----------

export interface DroppedFile {
  /** Relative path (folder drops keep their structure). */
  path: string
  file: File
}

/** Turn dropped / picked files into library entries: each .osk/.zip is a skin; a folder with skin.ini is a skin; loose files form an asset pack. */
export async function importFiles(items: DroppedFile[], onProgress?: (p: Progress) => void): Promise<Skin[]> {
  const out: Skin[] = []
  const archives = items.filter((i) => /\.(osk|zip)$/i.test(i.file.name))
  const rest = items.filter((i) => !archives.includes(i))
  const steps = archives.length + (rest.length ? 1 : 0)
  for (const [n, a] of archives.entries()) {
    try {
      const label = a.file.name.replace(/\.(osk|zip)$/i, '')
      const title = steps > 1 ? `Importing skin ${n + 1} of ${steps}` : 'Importing skin'
      // Phases of one archive: read 0–6%, index 6–12%, unzip 12–100%.
      const at = (f: number) => (n + f) / steps
      onProgress?.({ title, detail: `Reading ${label}…`, value: at(0.01) })
      await new Promise((r) => setTimeout(r, 30))
      const buf = await a.file.arrayBuffer()
      onProgress?.({ title, detail: `Opening ${label}…`, value: at(0.06) })
      await new Promise((r) => setTimeout(r, 30))
      out.push(
        await loadZipInWorker(buf, label, {
          onIndexed: () => onProgress?.({ title, detail: `${label} · unpacking…`, value: at(0.12) }),
          onProgress: (done, total) => onProgress?.({ title, detail: `${label} · ${done} / ${total} files`, value: at(0.12 + 0.88 * (total ? done / total : 0)) }),
        }),
      )
    } catch (e) {
      toast.error(`Could not open ${a.file.name}`, { description: String(e) })
    }
  }
  // Group the remaining files by top-level folder.
  const groups = new Map<string, DroppedFile[]>()
  for (const i of rest) {
    const p = norm(i.path)
    const top = p.includes('/') ? p.slice(0, p.indexOf('/')) : ''
    groups.set(top, [...(groups.get(top) ?? []), i])
  }
  let read = 0
  for (const [top, list] of groups) {
    const files = new Map<string, SkinFile>()
    for (const i of list) {
      read++
      if (read % 20 === 0) onProgress?.({ title: 'Importing files', detail: `${read} / ${rest.length} files`, value: (archives.length + read / rest.length) / steps })
      let p = norm(i.path)
      if (top) p = p.slice(top.length + 1)
      if (!(isImage(p) || isAudio(p) || /skin\.ini$/i.test(p))) continue
      files.set(keyOf(p), { path: p, data: new Uint8Array(await i.file.arrayBuffer()) })
    }
    if (!files.size) continue
    // A skin.ini one level down (folder/skin/skin.ini) → strip that too.
    out.push(makeSkin(files, top || `Imported assets ${new Date().toLocaleTimeString()}`))
  }
  return out
}

export function newBlankSkin() {
  const s = emptySkin('New skin')
  useStore.getState().addSkins([s])
}
