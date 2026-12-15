// Lossless skin.ini model: every original line is kept (comments, blank lines,
// unknown keys, duplicate keys, indentation, trailing `//` comments), so a
// parse → edit → serialize round trip only changes the lines that were edited.

export type IniLine =
  | { kind: 'raw'; text: string }
  | {
      kind: 'kv'
      key: string
      value: string
      /** whitespace before the key */
      indent: string
      /** separator between key and value as written, e.g. ": " */
      sep: string
      /** trailing comment including the `//`, with its leading whitespace */
      comment: string
    }

export interface IniSection {
  /** Section name without brackets; '' for lines before the first header. */
  name: string
  /** The header line exactly as written (empty for the preamble). */
  header: string
  lines: IniLine[]
}

export interface IniDoc {
  bom: boolean
  eol: string
  sections: IniSection[]
}

const KV_RE = /^(\s*)([^:\s/][^:]*?)(\s*:\s*)(.*)$/

function splitComment(rest: string): { value: string; comment: string } {
  const i = rest.indexOf('//')
  // A `//` right after a scheme (http://) is part of the value, not a comment.
  if (i >= 0 && !/[a-z]+:$/i.test(rest.slice(0, i))) {
    const before = rest.slice(0, i)
    const trimmed = before.replace(/\s+$/, '')
    return { value: trimmed, comment: before.slice(trimmed.length) + rest.slice(i) }
  }
  const trimmed = rest.replace(/\s+$/, '')
  return { value: trimmed, comment: rest.slice(trimmed.length) }
}

export function parseIni(text: string): IniDoc {
  const bom = text.charCodeAt(0) === 0xfeff
  if (bom) text = text.slice(1)
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const rawLines = text.split(/\r?\n/)
  // A trailing newline produces one empty last element; keep the doc tidy.
  if (rawLines.length && rawLines[rawLines.length - 1] === '') rawLines.pop()

  const sections: IniSection[] = [{ name: '', header: '', lines: [] }]
  for (const line of rawLines) {
    const h = /^\s*\[([^\]]+)\]\s*$/.exec(line)
    if (h) {
      sections.push({ name: h[1].trim(), header: line, lines: [] })
      continue
    }
    const cur = sections[sections.length - 1]
    if (/^\s*\/\//.test(line) || !line.trim()) {
      cur.lines.push({ kind: 'raw', text: line })
      continue
    }
    const m = KV_RE.exec(line)
    if (!m) {
      cur.lines.push({ kind: 'raw', text: line })
      continue
    }
    const { value, comment } = splitComment(m[4])
    cur.lines.push({ kind: 'kv', indent: m[1], key: m[2].trim(), sep: m[3], value, comment })
  }
  return { bom, eol, sections }
}

export function serializeIni(doc: IniDoc): string {
  const out: string[] = []
  for (const s of doc.sections) {
    if (s.header) out.push(s.header)
    for (const l of s.lines) {
      out.push(l.kind === 'raw' ? l.text : `${l.indent}${l.key}${l.sep}${l.value}${l.comment}`)
    }
  }
  return (doc.bom ? '﻿' : '') + out.join(doc.eol) + doc.eol
}

export function cloneIni(doc: IniDoc): IniDoc {
  return {
    bom: doc.bom,
    eol: doc.eol,
    sections: doc.sections.map((s) => ({ ...s, lines: s.lines.map((l) => ({ ...l })) })),
  }
}

// ---------- queries ----------

export function sectionsNamed(doc: IniDoc, name: string): IniSection[] {
  const n = name.toLowerCase()
  return doc.sections.filter((s) => s.name.toLowerCase() === n)
}

export function getSection(doc: IniDoc, name: string): IniSection | undefined {
  return sectionsNamed(doc, name)[0]
}

/** Last value wins, like osu!/lazer. Keys are case-insensitive. */
export function getValue(section: IniSection | undefined, key: string): string | undefined {
  if (!section) return undefined
  const k = key.toLowerCase()
  let v: string | undefined
  for (const l of section.lines) if (l.kind === 'kv' && l.key.toLowerCase() === k) v = l.value
  return v
}

export function entries(section: IniSection | undefined): [string, string][] {
  if (!section) return []
  const map = new Map<string, [string, string]>()
  for (const l of section.lines) if (l.kind === 'kv') map.set(l.key.toLowerCase(), [l.key, l.value])
  return [...map.values()]
}

export function maniaSections(doc: IniDoc): IniSection[] {
  return sectionsNamed(doc, 'Mania')
}

export function maniaSection(doc: IniDoc, keys: number): IniSection | undefined {
  return maniaSections(doc).find((s) => parseInt(getValue(s, 'Keys') ?? '', 10) === keys)
}

// ---------- mutations (in place; callers clone first) ----------

function detectIndent(section: IniSection): { indent: string; sep: string } {
  for (const l of section.lines) if (l.kind === 'kv') return { indent: l.indent, sep: l.sep }
  return { indent: '', sep: ': ' }
}

export function ensureSection(doc: IniDoc, name: string): IniSection {
  const s = getSection(doc, name)
  if (s) return s
  const last = doc.sections[doc.sections.length - 1]
  if (last && last.lines.length && !(last.lines[last.lines.length - 1].kind === 'raw' && !(last.lines.at(-1) as { text: string }).text.trim()))
    last.lines.push({ kind: 'raw', text: '' })
  const ns: IniSection = { name, header: `[${name}]`, lines: [] }
  doc.sections.push(ns)
  return ns
}

/** Sets a key (updating the last occurrence in place, or appending after the last key). */
export function setValue(section: IniSection, key: string, value: string) {
  const k = key.toLowerCase()
  for (let i = section.lines.length - 1; i >= 0; i--) {
    const l = section.lines[i]
    if (l.kind === 'kv' && l.key.toLowerCase() === k) {
      section.lines[i] = { ...l, value, comment: l.comment && /#[0-9a-f]{6}/i.test(l.comment) ? '' : l.comment }
      return
    }
  }
  const { indent, sep } = detectIndent(section)
  let at = section.lines.length
  while (at > 0) {
    const l = section.lines[at - 1]
    if (l.kind === 'raw' && !l.text.trim()) at--
    else break
  }
  section.lines.splice(at, 0, { kind: 'kv', indent, key, sep, value, comment: '' })
}

export function deleteKey(section: IniSection, key: string) {
  const k = key.toLowerCase()
  section.lines = section.lines.filter((l) => !(l.kind === 'kv' && l.key.toLowerCase() === k))
}

export function removeSections(doc: IniDoc, pred: (s: IniSection) => boolean) {
  doc.sections = doc.sections.filter((s) => !pred(s))
}

// ---------- value helpers ----------

export type RGBA = [number, number, number, number]

export function parseColour(v: string | undefined): RGBA | undefined {
  if (!v) return undefined
  const p = v.split(',').map((x) => parseInt(x.trim(), 10))
  if (p.length < 3 || p.slice(0, 3).some((n) => Number.isNaN(n))) return undefined
  const c = (n: number) => Math.max(0, Math.min(255, n))
  return [c(p[0]), c(p[1]), c(p[2]), p.length > 3 && !Number.isNaN(p[3]) ? c(p[3]) : 255]
}

export function formatColour(c: RGBA | [number, number, number], withAlpha = false): string {
  const base = `${c[0]},${c[1]},${c[2]}`
  return withAlpha && c.length > 3 ? `${base},${(c as RGBA)[3]}` : base
}

export function parseNumberList(v: string | undefined): number[] {
  if (!v) return []
  return v.split(',').map((x) => parseFloat(x.trim())).filter((n) => !Number.isNaN(n))
}
