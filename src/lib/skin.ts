import JSZip from 'jszip'
import { parseIni, serializeIni, cloneIni, type IniDoc } from './ini'

export interface SkinFile {
  /** Path inside the skin, forward slashes, original case. */
  path: string
  data: Uint8Array
}

export interface Skin {
  id: string
  /** Display name (falls back to the archive name). */
  name: string
  /** 'skin' for a real skin, 'pack' for loose assets imported without a skin.ini. */
  kind: 'skin' | 'pack'
  /** Keyed by lower-case path: lazer looks files up case-insensitively. */
  files: Map<string, SkinFile>
  /** Bumped on every change; used for caches. */
  rev: number
  createdAt: number
  /** Things worth telling the user about the import (e.g. dropped case-clash duplicates). */
  notes?: string[]
}

export const IMAGE_EXT = ['.png', '.jpg', '.jpeg']
export const AUDIO_EXT = ['.wav', '.ogg', '.mp3']

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

export const norm = (p: string) => p.replace(/\\/g, '/').replace(/^\.?\//, '').replace(/\/{2,}/g, '/')
export const keyOf = (p: string) => norm(p).toLowerCase()

export function extOf(p: string): string {
  const m = /\.[^./]+$/.exec(p)
  return m ? m[0].toLowerCase() : ''
}
export const isImage = (p: string) => IMAGE_EXT.includes(extOf(p))
export const isAudio = (p: string) => AUDIO_EXT.includes(extOf(p))

export function basename(p: string) {
  const n = norm(p)
  return n.slice(n.lastIndexOf('/') + 1)
}
export function dirname(p: string) {
  const n = norm(p)
  const i = n.lastIndexOf('/')
  return i < 0 ? '' : n.slice(0, i)
}

/** "Notes/Left-red@2x.png" → "notes/left-red" (lookup name, no scale suffix or extension). */
export function elementName(p: string): string {
  return keyOf(p).replace(/\.[^./]+$/, '').replace(/@2x$/, '')
}
export const is2x = (p: string) => /@2x\.[^./]+$/i.test(p)

// ---------- ini access ----------

const iniCache = new WeakMap<Skin, { rev: number; doc: IniDoc }>()

export function getIniFile(skin: Skin): SkinFile | undefined {
  return skin.files.get('skin.ini')
}

export function decodeText(data: Uint8Array): string {
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(data)
  return utf8
}

/** Parsed skin.ini (cached per revision). Callers must clone before mutating. */
export function getIni(skin: Skin): IniDoc {
  const c = iniCache.get(skin)
  if (c && c.rev === skin.rev) return c.doc
  const f = getIniFile(skin)
  const doc = parseIni(f ? decodeText(f.data) : '[General]\r\nName: New skin\r\nAuthor: \r\nVersion: latest\r\n')
  iniCache.set(skin, { rev: skin.rev, doc })
  return doc
}

export function withIni(skin: Skin, doc: IniDoc): Skin {
  const files = new Map(skin.files)
  const existing = files.get('skin.ini')
  files.set('skin.ini', { path: existing?.path ?? 'skin.ini', data: new TextEncoder().encode(serializeIni(doc)) })
  const next: Skin = { ...skin, files, rev: skin.rev + 1 }
  iniCache.set(next, { rev: next.rev, doc })
  return next
}

export function editIni(skin: Skin, fn: (doc: IniDoc) => void): Skin {
  const doc = cloneIni(getIni(skin))
  fn(doc)
  return withIni(skin, doc)
}

export function withFiles(skin: Skin, fn: (files: Map<string, SkinFile>) => void): Skin {
  const files = new Map(skin.files)
  fn(files)
  return { ...skin, files, rev: skin.rev + 1 }
}

export function putFile(files: Map<string, SkinFile>, path: string, data: Uint8Array) {
  const k = keyOf(path)
  const existing = files.get(k)
  files.set(k, { path: existing?.path ?? norm(path), data })
}

// ---------- lookup (mirrors lazer's legacy texture lookup) ----------

export interface Resolved {
  file: SkinFile
  /** 2 for @2x textures, 1 otherwise. */
  scale: number
}

/** Resolve an element name (e.g. "hitcircle", "Notes/Left-red") to a texture. */
export function resolveImage(skin: Skin | undefined, name: string): Resolved | undefined {
  if (!skin || !name) return undefined
  const base = keyOf(name).replace(/\.(png|jpe?g)$/, '')
  for (const ext of ['.png', '.jpg', '.jpeg']) {
    const hi = skin.files.get(`${base}@2x${ext}`)
    if (hi) return { file: hi, scale: 2 }
    const lo = skin.files.get(`${base}${ext}`)
    if (lo) return { file: lo, scale: 1 }
  }
  return undefined
}

/** Animation frames `name-0`, `name-1`, …; falls back to the single texture. */
export function resolveFrames(skin: Skin | undefined, name: string, sep = '-'): Resolved[] {
  const frames: Resolved[] = []
  for (let i = 0; i < 240; i++) {
    const r = resolveImage(skin, `${name}${sep}${i}`)
    if (!r) break
    frames.push(r)
  }
  if (frames.length) return frames
  const single = resolveImage(skin, name)
  return single ? [single] : []
}

/** All files belonging to an element: 1x/2x, any image extension, animation frames. */
export function filesOfElement(skin: Skin, name: string): SkinFile[] {
  const base = keyOf(name)
  const re = new RegExp(`^${escapeRe(base)}(-\\d+)?(@2x)?\\.(png|jpe?g)$`)
  return [...skin.files.values()].filter((f) => re.test(keyOf(f.path)))
}

export function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// ---------- loading ----------

function stripCommonRoot(paths: string[]): string {
  // Some .osk files wrap everything in one folder. If skin.ini sits inside a single
  // top-level folder, treat that folder as the root.
  const ini = paths.find((p) => /(^|\/)skin\.ini$/i.test(p))
  if (!ini) return ''
  const d = dirname(ini)
  if (!d) return ''
  const prefix = d + '/'
  return paths.every((p) => p.startsWith(prefix) || p.endsWith('/')) ? prefix : ''
}

export interface RawEntry {
  name: string
  data: Uint8Array
}

/** Turn unzipped entries into a skin (strips a wrapping folder, drops junk, reports case clashes). */
export function skinFromEntries(raw: RawEntry[], fallbackName: string): Skin {
  const root = stripCommonRoot(raw.map((e) => norm(e.name)))
  const files = new Map<string, SkinFile>()
  const notes: string[] = []
  for (const e of raw) {
    const path = norm(e.name).slice(root.length)
    if (!path || /(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db)/i.test(path)) continue
    const k = keyOf(path)
    const prev = files.get(k)
    if (prev) {
      // lazer is case-insensitive, so only one of these can ever be used.
      notes.push(`"${prev.path}" and "${path}" differ only in letter case; kept "${prev.path}".`)
      continue
    }
    files.set(k, { path, data: e.data })
  }
  const skin = makeSkin(files, fallbackName)
  if (notes.length) skin.notes = notes
  return skin
}

/** Unzip on the current thread (used by tests and as a fallback when workers are unavailable). */
export async function loadZip(buf: ArrayBuffer | Uint8Array, fallbackName: string): Promise<Skin> {
  const zip = await JSZip.loadAsync(buf)
  const entries = Object.values(zip.files).filter((e) => !e.dir)
  const raw = await Promise.all(entries.map(async (e) => ({ name: e.name, data: await e.async('uint8array') })))
  return skinFromEntries(raw, fallbackName)
}

export function makeSkin(files: Map<string, SkinFile>, fallbackName: string): Skin {
  const hasIni = files.has('skin.ini')
  const skin: Skin = {
    id: uid(),
    name: fallbackName,
    kind: hasIni ? 'skin' : 'pack',
    files,
    rev: 1,
    createdAt: Date.now(),
  }
  if (hasIni) {
    const name = iniName(skin)
    if (name) skin.name = name
  }
  return skin
}

export function iniName(skin: Skin): string | undefined {
  const g = getIni(skin).sections.find((s) => s.name.toLowerCase() === 'general')
  if (!g) return undefined
  let v: string | undefined
  for (const l of g.lines) if (l.kind === 'kv' && l.key.toLowerCase() === 'name') v = l.value
  return v?.trim() || undefined
}

export function emptySkin(name = 'New skin'): Skin {
  const ini = `[General]\r\nName: ${name}\r\nAuthor: \r\nVersion: latest\r\n\r\n[Colours]\r\nCombo1: 255,192,0\r\nCombo2: 0,202,0\r\nCombo3: 18,124,255\r\nCombo4: 242,24,57\r\n\r\n[Fonts]\r\nHitCirclePrefix: default\r\nHitCircleOverlap: -2\r\n`
  const files = new Map<string, SkinFile>()
  files.set('skin.ini', { path: 'skin.ini', data: new TextEncoder().encode(ini) })
  return makeSkin(files, name)
}

/** Clean name for a file download. */
export function safeFileName(s: string) {
  return s.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().slice(0, 150) || 'skin'
}

export async function exportOsk(skin: Skin): Promise<Blob> {
  const zip = new JSZip()
  for (const f of skin.files.values()) {
    const compress = isImage(f.path) || isAudio(f.path) ? 'STORE' : 'DEFLATE'
    zip.file(f.path, f.data, { compression: compress })
  }
  return zip.generateAsync({ type: 'blob', mimeType: 'application/octet-stream' })
}

export function totalSize(skin: Skin) {
  let n = 0
  for (const f of skin.files.values()) n += f.data.byteLength
  return n
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

export function duplicateSkin(skin: Skin, name: string): Skin {
  return { ...skin, id: uid(), name, files: new Map(skin.files), rev: skin.rev + 1, createdAt: Date.now() }
}

export { cloneIni }

// ---------- lazer's own skins ----------

/** Which of lazer's code-drawn skins a skin is based on (from skininfo.json), or null for a normal image skin. */
export type LazerBase = 'argon' | 'argon-pro' | 'triangles'

export function lazerBase(skin: Skin | undefined): LazerBase | null {
  const f = skin?.files.get('skininfo.json')
  if (!f) return null
  try {
    const info = JSON.parse(new TextDecoder().decode(f.data).replace(/^﻿/, '')) as { InstantiationInfo?: string }
    const t = info.InstantiationInfo ?? ''
    if (/\bArgonProSkin\b/.test(t)) return 'argon-pro'
    if (/\bArgonSkin\b/.test(t)) return 'argon'
    if (/\bTrianglesSkin\b|\bDefaultSkin\b/.test(t)) return 'triangles'
  } catch {
    // not JSON: treat as a normal skin
  }
  return null
}

export const LAZER_BASE_NAMES: Record<LazerBase, string> = {
  argon: 'osu! argon',
  'argon-pro': 'osu! argon pro',
  triangles: 'osu! triangles',
}
