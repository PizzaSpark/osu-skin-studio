import { CATEGORIES, INI_KEYS, categoriser, fontPrefixes, maniaReferencedNames, type CategoryId } from './categories'
import { cloneIni, ensureSection, getSection, getValue, removeSections, sectionsNamed, setValue, deleteKey } from './ini'
import { isManiaImageKey } from './mania'
import { elementName, filesOfElement, getIni, keyOf, norm, uid, withIni, type Skin, type SkinFile } from './skin'

export interface MixRecipe {
  name: string
  baseId: string
  /** Category → skin id providing it. Missing = from base. */
  sources: Partial<Record<CategoryId, string>>
  /** Advanced: single elements taken from a specific skin, applied last. */
  overrides: { element: string; fromId: string }[]
}

export interface MixReport {
  lines: string[]
  relocated: { from: string; to: string }[]
}

function slug(s: string) {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 24) || 'skin'
  )
}

/** Group key a file belongs to when deciding relocation. */
function groupOf(el: string, fonts: string[], maniaRefs: Set<string>): { group: string; referenced: boolean } {
  if (maniaRefs.has(el)) return { group: el, referenced: true }
  const stemmed = el.replace(/-\d+$/, '')
  if (maniaRefs.has(stemmed)) return { group: stemmed, referenced: true }
  for (const fp of fonts) if (el.startsWith(fp + '-') && fp.includes('/')) return { group: fp, referenced: true }
  return { group: el, referenced: false }
}

export function buildMix(library: Skin[], recipe: MixRecipe): { skin: Skin; report: MixReport } {
  const byId = new Map(library.map((s) => [s.id, s]))
  const base = byId.get(recipe.baseId)
  if (!base) throw new Error('Base skin not found')
  const report: MixReport = { lines: [], relocated: [] }
  const files = new Map<string, SkinFile>(base.files)
  const doc = cloneIni(getIni(base))
  const baseCat = categoriser(base)

  for (const cat of CATEGORIES) {
    const srcId = recipe.sources[cat.id]
    if (!srcId || srcId === base.id) continue
    const src = byId.get(srcId)
    if (!src) continue
    const srcDoc = getIni(src)
    const srcCat = categoriser(src)

    let removed = 0
    for (const [k, f] of base.files) {
      if (k === 'skin.ini' || k === 'skininfo.json') continue // the base decides what kind of skin this is
      if (baseCat.of(f) === cat.id && files.get(k) === f) {
        files.delete(k)
        removed++
      }
    }

    const incoming = [...src.files.values()].filter((f) => keyOf(f.path) !== 'skin.ini' && keyOf(f.path) !== 'skininfo.json' && srcCat.of(f) === cat.id)
    const fonts = fontPrefixes(srcDoc)
    const maniaRefs = maniaReferencedNames(srcDoc)
    // Find groups that clash (case-insensitively) with files that stay in the mix.
    const clashing = new Set<string>()
    for (const f of incoming) {
      if (files.has(keyOf(f.path))) {
        const { group, referenced } = groupOf(elementName(f.path), fonts, maniaRefs)
        if (referenced) clashing.add(group)
      }
    }
    const prefix = `mix/${slug(src.name)}/`
    const renames = new Map<string, string>()
    for (const g of clashing) {
      renames.set(g, prefix + g)
      report.relocated.push({ from: g, to: prefix + g })
    }
    let added = 0
    for (const f of incoming) {
      const { group } = groupOf(elementName(f.path), fonts, maniaRefs)
      const path = renames.has(group) ? prefix + norm(f.path) : norm(f.path)
      files.set(keyOf(path), { path, data: f.data })
      added++
    }
    const rename = (v: string) => {
      const k = keyOf(v.trim()).replace(/\.(png|jpe?g)$/, '')
      return renames.get(k) ?? v
    }

    // skin.ini parts that belong to this category
    if (cat.id === 'mania') {
      removeSections(doc, (s) => s.name.toLowerCase() === 'mania')
      for (const s of sectionsNamed(srcDoc, 'Mania')) {
        const copy = {
          ...s,
          lines: s.lines.map((l) => (l.kind === 'kv' && isManiaImageKey(l.key) ? { ...l, value: rename(l.value) } : { ...l })),
        }
        doc.sections.push(copy)
      }
    }
    if (cat.id === 'catch') {
      removeSections(doc, (s) => s.name.toLowerCase() === 'catchthebeat')
      const s = getSection(srcDoc, 'CatchTheBeat')
      if (s) doc.sections.push({ ...s, lines: s.lines.map((l) => ({ ...l })) })
    }
    for (const rule of INI_KEYS[cat.id] ?? []) {
      const target = ensureSection(doc, rule.section)
      for (const l of [...target.lines]) if (l.kind === 'kv' && rule.keys.test(l.key)) deleteKey(target, l.key)
      const from = getSection(srcDoc, rule.section)
      for (const l of from?.lines ?? []) {
        if (l.kind !== 'kv' || !rule.keys.test(l.key)) continue
        let value = l.value
        if (cat.id === 'numbers' && /Prefix$/i.test(l.key)) {
          const k = keyOf(value.trim())
          if (renames.has(k)) value = renames.get(k)!
        }
        setValue(target, l.key, value)
      }
    }
    // Hit circle numbers default to "default" when there is no prefix.
    if (cat.id === 'numbers') {
      const f = ensureSection(doc, 'Fonts')
      if (!getValue(f, 'HitCirclePrefix')) setValue(f, 'HitCirclePrefix', 'default')
    }
    report.lines.push(`${cat.label}: ${added} file(s) from “${src.name}”, replaced ${removed} from the base.`)
  }

  for (const o of recipe.overrides) {
    const src = byId.get(o.fromId)
    if (!src) continue
    for (const f of filesOfElement({ ...base, files } as Skin, o.element)) files.delete(keyOf(f.path))
    const got = filesOfElement(src, o.element)
    for (const f of got) files.set(keyOf(f.path), { path: norm(f.path), data: f.data })
    report.lines.push(`${o.element}: ${got.length} file(s) from “${src.name}”.`)
  }
  if (report.relocated.length)
    report.lines.push(
      `${report.relocated.length} element(s) clashed with a file of the same name (lazer ignores letter case), so they were moved under mix/ and skin.ini now points there.`,
    )

  const general = ensureSection(doc, 'General')
  setValue(general, 'Name', recipe.name)
  const skin: Skin = { id: uid(), name: recipe.name, kind: 'skin', files, rev: 1, createdAt: Date.now() }
  return { skin: withIni(skin, doc), report }
}
