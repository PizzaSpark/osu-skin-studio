import { categoriser, type CategoryId } from './categories'
import { elementName, is2x, isAudio, keyOf, type Skin, type SkinFile } from './skin'

export interface Element {
  /** lower-case element name, e.g. "notes/left-red" or "sliderb" (frames grouped) */
  name: string
  /** display name in original case */
  label: string
  category: CategoryId
  files: SkinFile[]
  /** best file to show (prefers @2x, first frame) */
  cover: SkinFile
  frames: number
  hd: boolean
  audio: boolean
}

const cache = new WeakMap<Skin, Element[]>()

export function elementsOf(skin: Skin): Element[] {
  const c = cache.get(skin)
  if (c) return c
  const cat = categoriser(skin)
  const groups = new Map<string, SkinFile[]>()
  for (const f of skin.files.values()) {
    const k = keyOf(f.path)
    if (k === 'skin.ini' || k === 'skininfo.json') continue
    const el = isAudio(k) ? k.replace(/\.[^./]+$/, '') : elementName(k)
    groups.set(el, [...(groups.get(el) ?? []), f])
  }
  // Merge animation frames "name-0", "name-1", … (and "sliderb0", "sliderb1"…) into one element.
  const merged = new Map<string, SkinFile[]>()
  for (const [el, files] of groups) {
    const m = /^(.*?)(-?)(\d+)$/.exec(el)
    let key = el
    if (m && !isAudio(files[0].path)) {
      const base = m[1]
      const sep = m[2]
      const sibling0 = `${base}${sep}0`
      const sibling1 = `${base}${sep}1`
      if ((groups.has(sibling0) && groups.has(sibling1)) || (sep === '-' && groups.has(sibling0) && el !== sibling0)) key = `${base}${sep}{n}`
    }
    merged.set(key, [...(merged.get(key) ?? []), ...files])
  }
  const out: Element[] = []
  for (const [name, files] of merged) {
    files.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }))
    const animated = name.endsWith('{n}')
    const images = files.filter((f) => !isAudio(f.path))
    const firstFrame = animated ? images.filter((f) => /(-?)0(@2x)?\.[a-z]+$/i.test(f.path)) : images
    const cover = firstFrame.find((f) => is2x(f.path)) ?? firstFrame[0] ?? images.find((f) => is2x(f.path)) ?? files[0]
    const label = animated ? cover.path.replace(/(-?)0(@2x)?\.[^./]+$/i, '$1{n}') : cover.path.replace(/(@2x)?\.[^./]+$/i, '')
    out.push({
      name,
      label,
      category: cat.of(cover),
      files,
      cover,
      frames: animated ? new Set(images.map((f) => elementName(f.path))).size : 1,
      hd: files.some((f) => is2x(f.path)),
      audio: isAudio(cover.path),
    })
  }
  out.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
  cache.set(skin, out)
  return out
}

/** Name to look up the same element in another skin. */
export function lookupName(el: Element): string {
  return el.name.replace(/-?\{n\}$/, '')
}
