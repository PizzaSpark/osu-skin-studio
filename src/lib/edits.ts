// Higher-level skin edits: recolour files, per-column mania variants.

import { encodePng, recolour, toImageData, type RecolourOp, type RecolourOptions } from './image'
import { ensureSection, maniaSection, setValue, type IniDoc } from './ini'
import { partChain, partIniKey, type ManiaPart } from './mania'
import { cloneIni, filesOfElement, getIni, keyOf, norm, resolveImage, withIni, type Skin, type SkinFile } from './skin'

/** Recolour the given files in place (same paths). JPGs are re-saved as PNG data under the same name. */
export async function recolourFiles(
  skin: Skin,
  files: SkinFile[],
  op: RecolourOp,
  opts: RecolourOptions,
): Promise<{ skin: Skin; changed: number }> {
  const out = new Map(skin.files)
  let changed = 0
  for (const f of files) {
    const img = await toImageData(f.data, f.path)
    if (!img) continue
    const data = await encodePng(recolour(img, op, opts))
    const target = f.path.replace(/\.(jpe?g)$/i, '.png')
    if (target !== f.path) out.delete(keyOf(f.path))
    out.set(keyOf(target), { path: target, data })
    changed++
  }
  return { skin: { ...skin, files: out, rev: skin.rev + 1 }, changed }
}

export interface ColumnVariantPlan {
  keys: number
  /** Hex per column. */
  colours: string[]
  /** Short names used in file names, e.g. "red", "teal". */
  names: string[]
  parts: ManiaPart[]
  op: (to: string) => RecolourOp
  opts: RecolourOptions
  /** Folder new images go in; empty = next to each original image. */
  folder: string
}

/**
 * For each column, recolour the image that column currently uses for each part and
 * point NoteImage{i} / KeyImage{i}D … in that key count's [Mania] section at the new file.
 * Columns sharing a source image and colour share one output file.
 */
export async function makeColumnVariants(skin: Skin, plan: ColumnVariantPlan): Promise<{ skin: Skin; created: string[]; skipped: string[] }> {
  const doc: IniDoc = cloneIni(getIni(skin))
  let section = maniaSection(doc, plan.keys)
  if (!section) {
    section = { name: 'Mania', header: '[Mania]', lines: [] }
    setValue(section, 'Keys', String(plan.keys))
    doc.sections.push(section)
  }
  const files = new Map(skin.files)
  const created: string[] = []
  const skipped: string[] = []
  const done = new Map<string, string>() // `${srcElement}|${hex}` → new element name
  const view: Skin = { ...skin, files }

  for (let col = 0; col < plan.keys; col++) {
    const hex = plan.colours[col]
    const cname = (plan.names[col] || hex.replace('#', '')).replace(/[^a-z0-9_-]+/gi, '-')
    for (const part of plan.parts) {
      const chain = partChain(section, part, col, plan.keys)
      const srcName = chain.find((n) => resolveImage(view, n))
      if (!srcName) {
        skipped.push(`column ${col + 1} ${part}: no image found (${chain[0]})`)
        continue
      }
      const memo = `${keyOf(srcName)}|${hex}`
      let newName = done.get(memo)
      if (!newName) {
        const leaf = norm(srcName).split('/').pop()!.replace(/-(red|teal|aqua|blue|white|pink|gold|violet|[0-9a-f]{6})$/i, '')
        const srcDir = norm(srcName).includes('/') ? norm(srcName).slice(0, norm(srcName).lastIndexOf('/')) : ''
        const dir = plan.folder || srcDir
        newName = `${dir ? dir + '/' : ''}${leaf}-${cname}`
        const srcFiles = filesOfElement(view, srcName)
        for (const f of srcFiles) {
          const img = await toImageData(f.data, f.path)
          if (!img) continue
          const suffix = f.path.slice(norm(srcName).length).replace(/\.(jpe?g)$/i, '.png') // e.g. "@2x.png", "-0.png"
          const path = `${newName}${suffix}`
          files.set(keyOf(path), { path, data: await encodePng(recolour(img, plan.op(hex), plan.opts)) })
          created.push(path)
        }
        done.set(memo, newName)
      }
      setValue(section, partIniKey(part, col), newName)
      // When a hold head was falling back to the note image, write it explicitly too.
      if (part === 'note') {
        for (const dep of ['head', 'tail'] as ManiaPart[]) {
          if (!plan.parts.includes(dep) && partChain(section, dep, col, plan.keys).every((n) => !resolveImage(view, n) || keyOf(n) === keyOf(srcName)))
            setValue(section, partIniKey(dep, col), newName)
        }
      }
    }
  }
  ensureSection(doc, 'General')
  return { skin: withIni({ ...skin, files, rev: skin.rev + 1 }, doc), created, skipped }
}
