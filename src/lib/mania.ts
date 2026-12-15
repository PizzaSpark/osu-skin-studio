import { getValue, maniaSection, parseColour, parseNumberList, type IniSection, type RGBA } from './ini'
import { getIni, type Skin } from './skin'

/** Legacy column "type" → default texture suffix: '1', '2' or 'S' (lazer StageDefinition). */
export function columnType(col: number, keys: number): '1' | '2' | 'S' {
  if (keys % 2 === 1 && col === (keys - 1) / 2) return 'S'
  const half = Math.floor(keys / 2)
  const i = col < half ? col : keys - 1 - col
  return i % 2 === 0 ? '1' : '2'
}

export type ManiaPart = 'note' | 'head' | 'body' | 'tail' | 'key' | 'keyD'

export const PART_LABEL: Record<ManiaPart, string> = {
  note: 'Note',
  head: 'Hold head',
  body: 'Hold body',
  tail: 'Hold tail',
  key: 'Key',
  keyD: 'Key (pressed)',
}

export function partIniKey(part: ManiaPart, col: number): string {
  switch (part) {
    case 'note':
      return `NoteImage${col}`
    case 'head':
      return `NoteImage${col}H`
    case 'body':
      return `NoteImage${col}L`
    case 'tail':
      return `NoteImage${col}T`
    case 'key':
      return `KeyImage${col}`
    case 'keyD':
      return `KeyImage${col}D`
  }
}

export function partDefault(part: ManiaPart, col: number, keys: number): string {
  const t = columnType(col, keys)
  switch (part) {
    case 'note':
      return `mania-note${t}`
    case 'head':
      return `mania-note${t}H`
    case 'body':
      return `mania-note${t}L`
    case 'tail':
      return `mania-note${t}T`
    case 'key':
      return `mania-key${t}`
    case 'keyD':
      return `mania-key${t}D`
  }
}

/** Element name lazer would ask for, before falling back. */
export function partName(section: IniSection | undefined, part: ManiaPart, col: number, keys: number): string {
  return getValue(section, partIniKey(part, col))?.trim() || partDefault(part, col, keys)
}

/** Fallback chain lazer uses when a part has no texture (head → note, tail → head → note). */
export function partChain(section: IniSection | undefined, part: ManiaPart, col: number, keys: number): string[] {
  const n = (p: ManiaPart) => partName(section, p, col, keys)
  if (part === 'head') return [n('head'), n('note')]
  if (part === 'tail') return [n('tail'), n('head'), n('note')]
  return [n(part)]
}

export interface ManiaLayout {
  keys: number
  columnWidth: number[]
  columnSpacing: number[]
  columnLineWidth: number[]
  hitPosition: number
  lightPosition: number
  scorePosition: number
  comboPosition: number
  widthForNoteHeightScale: number
  judgementLine: boolean
  keysUnderNotes: boolean
  upsideDown: boolean
  noteBodyStyle: number
  colour: RGBA[]
  colourLight: RGBA[]
  colourColumnLine: RGBA
  colourJudgementLine: RGBA
  colourHold: RGBA
  colourBarline: RGBA
  barlineHeight: number
  lightFramePerSecond: number
  stageLeft: string
  stageRight: string
  stageBottom: string
  stageHint: string
  stageLight: string
  lightingN: string
  lightingL: string
  hit: Record<string, string>
  section?: IniSection
}

/** Stable's default column width, by key count (LegacyManiaSkinConfiguration). */
export const DEFAULT_COLUMN_WIDTH = 30

export function maniaLayout(skin: Skin | undefined, keys: number): ManiaLayout {
  const section = skin ? maniaSection(getIni(skin), keys) : undefined
  const g = (k: string) => getValue(section, k)
  const num = (k: string, d: number) => {
    const v = parseFloat(g(k) ?? '')
    return Number.isNaN(v) ? d : v
  }
  const list = (k: string, n: number, d: number) => {
    const p = parseNumberList(g(k))
    return Array.from({ length: n }, (_, i) => p[i] ?? p[p.length - 1] ?? d)
  }
  const colourList = (prefix: string, d: RGBA) =>
    Array.from({ length: keys }, (_, i) => parseColour(g(`${prefix}${i + 1}`)) ?? d)
  const hit: Record<string, string> = {}
  for (const [k, d] of [
    ['Hit0', 'mania-hit0'],
    ['Hit50', 'mania-hit50'],
    ['Hit100', 'mania-hit100'],
    ['Hit200', 'mania-hit200'],
    ['Hit300', 'mania-hit300'],
    ['Hit300g', 'mania-hit300g'],
  ])
    hit[k] = g(k)?.trim() || d
  return {
    keys,
    columnWidth: list('ColumnWidth', keys, DEFAULT_COLUMN_WIDTH),
    columnSpacing: list('ColumnSpacing', Math.max(0, keys - 1), 0),
    columnLineWidth: list('ColumnLineWidth', keys + 1, 2),
    hitPosition: num('HitPosition', 402),
    lightPosition: num('LightPosition', 413),
    scorePosition: num('ScorePosition', 325),
    comboPosition: num('ComboPosition', 111),
    widthForNoteHeightScale: num('WidthForNoteHeightScale', 0),
    judgementLine: (g('JudgementLine') ?? '1').trim() !== '0',
    keysUnderNotes: (g('KeysUnderNotes') ?? '0').trim() === '1',
    upsideDown: (g('UpsideDown') ?? '0').trim() === '1',
    noteBodyStyle: num('NoteBodyStyle', 1),
    colour: colourList('Colour', [0, 0, 0, 255]),
    colourLight: colourList('ColourLight', [255, 255, 255, 255]),
    colourColumnLine: parseColour(g('ColourColumnLine')) ?? [255, 255, 255, 255],
    colourJudgementLine: parseColour(g('ColourJudgementLine')) ?? [255, 255, 255, 255],
    colourHold: parseColour(g('ColourHold')) ?? [255, 191, 51, 255],
    colourBarline: parseColour(g('ColourBarline')) ?? [255, 255, 255, 255],
    barlineHeight: num('BarlineHeight', 1.2),
    lightFramePerSecond: num('LightFramePerSecond', 60),
    stageLeft: g('StageLeft')?.trim() || 'mania-stage-left',
    stageRight: g('StageRight')?.trim() || 'mania-stage-right',
    stageBottom: g('StageBottom')?.trim() || 'mania-stage-bottom',
    stageHint: g('StageHint')?.trim() || 'mania-stage-hint',
    stageLight: g('StageLight')?.trim() || 'mania-stage-light',
    lightingN: g('LightingN')?.trim() || 'lightingN',
    lightingL: g('LightingL')?.trim() || 'lightingL',
    hit,
    section,
  }
}

/** Key counts that have a [Mania] section. */
export function maniaKeyCounts(skin: Skin): number[] {
  const out = new Set<number>()
  for (const s of getIni(skin).sections) {
    if (s.name.toLowerCase() !== 'mania') continue
    const k = parseInt(getValue(s, 'Keys') ?? '', 10)
    if (k > 0) out.add(k)
  }
  return [...out].sort((a, b) => a - b)
}

/** Every [Mania] key whose value names an image. */
export function isManiaImageKey(key: string): boolean {
  return /^(KeyImage\d+D?|NoteImage\d+[HLT]?|Stage(Left|Right|Bottom|Hint|Light)|Lighting[NL]|WarningArrow|Hit(0|50|100|200|300|300g))$/i.test(
    key,
  )
}
