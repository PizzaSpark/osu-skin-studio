// Minimal IndexedDB persistence so imported skins survive a page reload.

import type { Skin, SkinFile } from './skin'

const DB = 'osu-skin-editor'
const STORE = 'skins'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' })
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

interface Stored {
  id: string
  name: string
  kind: Skin['kind']
  createdAt: number
  notes?: string[]
  files: { path: string; data: Blob }[]
}

const blobs = new WeakMap<Uint8Array, Blob>()
const blobOf = (d: Uint8Array) => {
  let b = blobs.get(d)
  if (!b) {
    b = new Blob([d as BlobPart])
    blobs.set(d, b)
  }
  return b
}

export async function saveSkin(skin: Skin) {
  const db = await open()
  const rec: Stored = {
    id: skin.id,
    name: skin.name,
    kind: skin.kind,
    createdAt: skin.createdAt,
    notes: skin.notes,
    files: [...skin.files.values()].map((f) => ({ path: f.path, data: blobOf(f.data) })),
  }
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(rec)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  db.close()
}

export async function deleteSkin(id: string) {
  const db = await open()
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).delete(id)
    tx.oncomplete = () => resolve()
    tx.onerror = () => resolve()
  })
  db.close()
}

export async function loadAll(onProgress?: (done: number, total: number, name: string) => void): Promise<Skin[]> {
  const db = await open()
  const recs = await new Promise<Stored[]>((resolve, reject) => {
    const r = db.transaction(STORE, 'readonly').objectStore(STORE).getAll()
    r.onsuccess = () => resolve(r.result as Stored[])
    r.onerror = () => reject(r.error)
  })
  db.close()
  const out: Skin[] = []
  for (const [i, rec] of recs.entries()) {
    onProgress?.(i, recs.length, rec.name)
    const files = new Map<string, SkinFile>()
    await Promise.all(
      rec.files.map(async (f) => {
        const data = new Uint8Array(await f.data.arrayBuffer())
        blobs.set(data, f.data)
        files.set(f.path.toLowerCase(), { path: f.path, data })
      }),
    )
    out.push({ id: rec.id, name: rec.name, kind: rec.kind, createdAt: rec.createdAt, notes: rec.notes, files, rev: 1 })
    onProgress?.(i + 1, recs.length, rec.name)
  }
  return out.sort((a, b) => a.createdAt - b.createdAt)
}
