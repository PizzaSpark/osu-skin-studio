import { getSection, getValue, maniaSections } from './ini'
import { columnType, isManiaImageKey, partDefault, type ManiaPart } from './mania'
import { getIni, resolveImage, keyOf, type Skin } from './skin'

export type Severity = 'error' | 'warning' | 'info'

export interface Issue {
  severity: Severity
  title: string
  detail: string
  /** Where to jump to fix it. */
  section?: string
  key?: string
  keys?: number
  /** One-click fix: remove the broken key so lazer falls back to this default element. */
  fallback?: string
}

const isBlankRef = (v: string) => v.startsWith('!') || /(^|\/)blank$/i.test(v)

export function validate(skin: Skin): Issue[] {
  if (skin.kind === 'pack') return []
  const issues: Issue[] = []
  const doc = getIni(skin)
  const general = getSection(doc, 'General')

  if (!skin.files.has('skin.ini'))
    issues.push({ severity: 'error', title: 'No skin.ini', detail: 'lazer needs a skin.ini at the root of the .osk.' })

  const version = getValue(general, 'Version')
  if (!version)
    issues.push({
      severity: 'warning',
      title: 'No Version in [General]',
      detail: 'Without a Version, lazer treats the skin as version 1.0: legacy mania and several newer elements will not render.',
      section: 'General',
      key: 'Version',
    })
  if (!getValue(general, 'Name')) issues.push({ severity: 'info', title: 'No Name in [General]', detail: 'The skin will show up unnamed in lazer.', section: 'General', key: 'Name' })

  for (const s of maniaSections(doc)) {
    const keys = parseInt(getValue(s, 'Keys') ?? '', 10)
    if (!(keys > 0)) {
      issues.push({ severity: 'warning', title: '[Mania] section without Keys', detail: 'This section is ignored.', section: 'Mania' })
      continue
    }
    for (const l of s.lines) {
      if (l.kind !== 'kv' || !isManiaImageKey(l.key)) continue
      const v = l.value.trim()
      if (!v) continue
      if (isBlankRef(v)) continue
      const isNoteOrKey = /^(KeyImage|NoteImage)/i.test(l.key)
      if (!resolveImage(skin, v) && !resolveImage(skin, `${v}-0`)) {
        const fallback = defaultFor(l.key, keys)
        issues.push({
          fallback: fallback && (resolveImage(skin, fallback) || resolveImage(skin, `${fallback}-0`)) ? fallback : undefined,
          severity: isNoteOrKey ? 'error' : 'warning',
          title: `${keys}K ${l.key} → “${v}” is missing`,
          detail: isNoteOrKey
            ? 'lazer draws nothing for a note or key whose image is missing.'
            : 'This element will not be drawn.',
          section: 'Mania',
          key: l.key,
          keys,
        })
      }
    }
    // lazer only uses legacy mania rendering when the skin has a key texture.
    const key0 = getValue(s, 'KeyImage0')?.trim() || `mania-key${columnType(0, keys)}`
    if (!resolveImage(skin, key0) && !resolveImage(skin, 'mania-key1'))
      issues.push({
        severity: 'error',
        title: `${keys}K has no key texture`,
        detail: `Neither ${getValue(s, 'KeyImage0') ? `“${key0}”` : '“mania-key1”'} exists, so lazer falls back to its own default mania skin for ${keys}K.`,
        section: 'Mania',
        key: 'KeyImage0',
        keys,
      })
  }

  const fonts = getSection(doc, 'Fonts')
  for (const [k, def] of [
    ['HitCirclePrefix', 'default'],
    ['ScorePrefix', 'score'],
    ['ComboPrefix', 'score'],
  ] as const) {
    const prefix = getValue(fonts, k)?.trim() || def
    const missing = [...'0123456789'].filter((d) => !resolveImage(skin, `${prefix}-${d}`))
    if (missing.length === 10 && getValue(fonts, k))
      issues.push({ severity: 'warning', title: `${k} “${prefix}” has no digit images`, detail: `None of ${prefix}-0 … ${prefix}-9 exist; lazer will use its default numbers.`, section: 'Fonts', key: k })
    else if (missing.length && missing.length < 10)
      issues.push({ severity: 'warning', title: `${k} is missing digits ${missing.join(', ')}`, detail: `Expected ${prefix}-${missing[0]}.png (or @2x).`, section: 'Fonts', key: k })
  }

  // @2x without 1x is fine; 1x and @2x with very different aspect is suspicious? Skip. Case clashes:
  const seen = new Map<string, string>()
  for (const f of skin.files.values()) {
    const k = keyOf(f.path)
    if (seen.has(k) && seen.get(k) !== f.path)
      issues.push({ severity: 'warning', title: 'Two files differ only in letter case', detail: `${seen.get(k)} / ${f.path}` })
    seen.set(k, f.path)
  }
  for (const n of skin.notes ?? []) issues.push({ severity: 'info', title: 'Import note', detail: n })

  // Common gotcha the user hit: coloured mania notes look black with timing-based colouring.
  return issues
}

function defaultFor(key: string, keys: number): string | undefined {
  const m = /^(KeyImage|NoteImage)(\d+)(D|H|L|T)?$/i.exec(key)
  if (!m) return undefined
  const col = parseInt(m[2], 10)
  const suf = (m[3] ?? '').toUpperCase()
  const part: ManiaPart = m[1].toLowerCase() === 'keyimage' ? (suf === 'D' ? 'keyD' : 'key') : suf === 'H' ? 'head' : suf === 'L' ? 'body' : suf === 'T' ? 'tail' : 'note'
  return partDefault(part, col, keys)
}
