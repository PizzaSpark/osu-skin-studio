// .osu / .osz parsing, slider curves, and conversion between rulesets for the preview.

import JSZip from 'jszip'

export type Vec = [number, number]

export interface SliderData {
  /** Sampled path in osu! pixels. */
  points: Vec[]
  /** Cumulative length at each point. */
  cum: number[]
  length: number
  repeats: number
  /** Duration of one span in ms. */
  spanDuration: number
}

export interface HitObject {
  kind: 'circle' | 'slider' | 'spinner' | 'hold'
  x: number
  y: number
  time: number
  endTime: number
  newCombo: boolean
  comboIndex: number
  comboNumber: number
  slider?: SliderData
  /** mania column */
  column?: number
}

export interface Beatmap {
  title: string
  artist: string
  version: string
  creator: string
  mode: number
  cs: number
  ar: number
  od: number
  hp: number
  sliderMultiplier: number
  objects: HitObject[]
  comboColours?: [number, number, number][]
  audio?: Blob
  background?: Blob
  /** Source .osz, for picking another difficulty. */
  difficulties?: { name: string; text: string }[]
  zip?: JSZip
}

// ---------- curves ----------

function lerp(a: Vec, b: Vec, t: number): Vec {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}
const dist = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1])

function bezier(points: Vec[]): Vec[] {
  const n = Math.max(8, Math.min(200, Math.ceil(points.reduce((s, p, i) => (i ? s + dist(points[i - 1], p) : 0), 0) / 4)))
  const out: Vec[] = []
  for (let i = 0; i <= n; i++) {
    let pts = points.slice()
    const t = i / n
    while (pts.length > 1) {
      const next: Vec[] = []
      for (let j = 0; j < pts.length - 1; j++) next.push(lerp(pts[j], pts[j + 1], t))
      pts = next
    }
    out.push(pts[0])
  }
  return out
}

function perfect(a: Vec, b: Vec, c: Vec): Vec[] | null {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]))
  if (Math.abs(d) < 1e-3) return null
  const a2 = a[0] ** 2 + a[1] ** 2,
    b2 = b[0] ** 2 + b[1] ** 2,
    c2 = c[0] ** 2 + c[1] ** 2
  const cx = (a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d
  const cy = (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d
  const r = Math.hypot(a[0] - cx, a[1] - cy)
  const t0 = Math.atan2(a[1] - cy, a[0] - cx)
  let t1 = Math.atan2(c[1] - cy, c[0] - cx)
  // Direction: does b lie on the way from a to c counter-clockwise?
  const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  if (cross < 0) {
    while (t1 < t0) t1 += Math.PI * 2
  } else {
    while (t1 > t0) t1 -= Math.PI * 2
  }
  const n = Math.max(8, Math.ceil((Math.abs(t1 - t0) * r) / 4))
  const out: Vec[] = []
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n
    out.push([cx + Math.cos(t) * r, cy + Math.sin(t) * r])
  }
  return out
}

function catmull(points: Vec[]): Vec[] {
  const out: Vec[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i],
      p1 = points[i],
      p2 = points[i + 1],
      p3 = points[i + 2] ?? p2
    for (let s = 0; s < 50; s++) {
      const t = s / 50,
        t2 = t * t,
        t3 = t2 * t
      out.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ])
    }
  }
  out.push(points[points.length - 1])
  return out
}

export function buildPath(type: string, ctrl: Vec[], length: number): { points: Vec[]; cum: number[]; length: number } {
  let pts: Vec[]
  if (type === 'L') pts = ctrl
  else if (type === 'P' && ctrl.length === 3) pts = perfect(ctrl[0], ctrl[1], ctrl[2]) ?? bezier(ctrl)
  else if (type === 'C') pts = catmull(ctrl)
  else {
    pts = []
    let seg: Vec[] = [ctrl[0]]
    for (let i = 1; i < ctrl.length; i++) {
      seg.push(ctrl[i])
      const red = i < ctrl.length - 1 && ctrl[i][0] === ctrl[i + 1][0] && ctrl[i][1] === ctrl[i + 1][1]
      if (red || i === ctrl.length - 1) {
        const b = bezier(seg)
        pts.push(...(pts.length ? b.slice(1) : b))
        seg = [ctrl[i]]
        if (red) i++
      }
    }
  }
  // Measure, then cut to (or extend to) the declared length.
  const out: Vec[] = [pts[0]]
  const cum = [0]
  for (let i = 1; i < pts.length; i++) {
    const d = dist(pts[i - 1], pts[i])
    if (d === 0) continue
    const total = cum[cum.length - 1] + d
    if (length > 0 && total >= length) {
      out.push(lerp(pts[i - 1], pts[i], (length - cum[cum.length - 1]) / d))
      cum.push(length)
      return { points: out, cum, length }
    }
    out.push(pts[i])
    cum.push(total)
  }
  const have = cum[cum.length - 1]
  if (length > have && out.length >= 2) {
    const a = out[out.length - 2],
      b = out[out.length - 1]
    const d = dist(a, b) || 1
    out.push([b[0] + ((b[0] - a[0]) / d) * (length - have), b[1] + ((b[1] - a[1]) / d) * (length - have)])
    cum.push(length)
  }
  return { points: out, cum, length: cum[cum.length - 1] }
}

export function pointAt(s: SliderData, progress: number): Vec {
  const target = Math.max(0, Math.min(1, progress)) * s.length
  let lo = 0,
    hi = s.cum.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (s.cum[mid] < target) lo = mid + 1
    else hi = mid
  }
  if (lo === 0) return s.points[0]
  const a = s.cum[lo - 1],
    b = s.cum[lo]
  return lerp(s.points[lo - 1], s.points[lo], b === a ? 0 : (target - a) / (b - a))
}

/** Ball progress (0..1 along the path) at time t, accounting for repeats. */
export function sliderProgress(o: HitObject, t: number): number {
  const s = o.slider!
  const p = (t - o.time) / s.spanDuration
  const span = Math.max(0, Math.min(s.repeats - 1, Math.floor(p)))
  const f = Math.max(0, Math.min(1, p - span))
  return span % 2 === 0 ? f : 1 - f
}

// ---------- parsing ----------

function sections(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>()
  let cur = ''
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('//')) continue
    const m = /^\[(.+)\]$/.exec(line)
    if (m) {
      cur = m[1]
      out.set(cur, [])
      continue
    }
    out.get(cur)?.push(line)
  }
  return out
}

function kv(lines: string[] | undefined): Record<string, string> {
  const o: Record<string, string> = {}
  for (const l of lines ?? []) {
    const i = l.indexOf(':')
    if (i > 0) o[l.slice(0, i).trim()] = l.slice(i + 1).trim()
  }
  return o
}

export function parseOsu(text: string): Beatmap {
  const s = sections(text)
  const gen = kv(s.get('General'))
  const meta = kv(s.get('Metadata'))
  const diff = kv(s.get('Difficulty'))
  const mode = parseInt(gen.Mode ?? '0', 10) || 0
  const cs = parseFloat(diff.CircleSize ?? '4')
  const od = parseFloat(diff.OverallDifficulty ?? '8')
  const ar = parseFloat(diff.ApproachRate ?? diff.OverallDifficulty ?? '9')
  const sliderMultiplier = parseFloat(diff.SliderMultiplier ?? '1.4') || 1.4

  const timing = (s.get('TimingPoints') ?? [])
    .map((l) => l.split(','))
    .map((p) => ({ time: parseFloat(p[0]), beatLength: parseFloat(p[1]), uninherited: p[6] === undefined ? true : p[6] === '1' }))
    .filter((p) => !Number.isNaN(p.time))
    .sort((a, b) => a.time - b.time)

  const colours: [number, number, number][] = []
  for (const [k, v] of Object.entries(kv(s.get('Colours'))))
    if (/^Combo\d+$/.test(k)) {
      const c = v.split(',').map((x) => parseInt(x, 10))
      if (c.length >= 3) colours.push([c[0], c[1], c[2]])
    }

  const keys = Math.max(1, Math.round(cs))
  const objects: HitObject[] = []
  for (const l of s.get('HitObjects') ?? []) {
    const p = l.split(',')
    if (p.length < 4) continue
    const x = parseFloat(p[0]),
      y = parseFloat(p[1]),
      time = parseInt(p[2], 10),
      type = parseInt(p[3], 10)
    const newCombo = (type & 4) !== 0
    const base = { x, y, time, endTime: time, newCombo, comboIndex: 0, comboNumber: 0, column: mode === 3 ? Math.min(keys - 1, Math.floor((x * keys) / 512)) : undefined }
    if (type & 2) {
      const [ct, ...rest] = (p[5] ?? 'L').split('|')
      const ctrl: Vec[] = [[x, y], ...rest.map((q) => q.split(':').map(Number) as Vec)]
      const repeats = Math.max(1, parseInt(p[6] ?? '1', 10))
      const length = parseFloat(p[7] ?? '0')
      let bl = 500,
        sv = 1
      for (const tp of timing) {
        if (tp.time > time) break
        if (tp.uninherited) {
          bl = tp.beatLength
          sv = 1
        } else if (tp.beatLength < 0) sv = Math.max(0.1, Math.min(10, -100 / tp.beatLength))
      }
      const path = buildPath(ct, ctrl, length)
      const spanDuration = (path.length / (sliderMultiplier * 100 * sv)) * bl
      objects.push({ ...base, kind: 'slider', endTime: time + spanDuration * repeats, slider: { ...path, repeats, spanDuration } })
    } else if (type & 8) {
      objects.push({ ...base, kind: 'spinner', x: 256, y: 192, newCombo: true, endTime: parseInt(p[5] ?? `${time}`, 10) })
    } else if (type & 128) {
      objects.push({ ...base, kind: 'hold', endTime: parseInt((p[5] ?? `${time}`).split(':')[0], 10) })
    } else objects.push({ ...base, kind: 'circle' })
  }
  objects.sort((a, b) => a.time - b.time)
  assignCombos(objects)

  return {
    title: meta.Title ?? 'Unknown',
    artist: meta.Artist ?? '',
    version: meta.Version ?? '',
    creator: meta.Creator ?? '',
    mode,
    cs,
    ar,
    od,
    hp: parseFloat(diff.HPDrainRate ?? '5'),
    sliderMultiplier,
    objects,
    comboColours: colours.length ? colours : undefined,
  }
}

export function assignCombos(objects: HitObject[]) {
  let idx = -1,
    num = 0
  for (const o of objects) {
    if (o.newCombo || idx < 0 || o.kind === 'spinner') {
      idx++
      num = 0
    }
    num++
    o.comboIndex = idx
    o.comboNumber = num
  }
}

export async function loadOsz(buf: ArrayBuffer, preferred?: string): Promise<Beatmap> {
  const zip = await JSZip.loadAsync(buf)
  const osuFiles = Object.values(zip.files).filter((f) => !f.dir && f.name.toLowerCase().endsWith('.osu'))
  if (!osuFiles.length) throw new Error('No .osu difficulty inside this .osz')
  const difficulties = await Promise.all(osuFiles.map(async (f) => ({ name: f.name, text: await f.async('string') })))
  const pick = difficulties.find((d) => d.name === preferred) ?? difficulties[0]
  return fromOszText(zip, difficulties, pick)
}

export async function fromOszText(zip: JSZip, difficulties: { name: string; text: string }[], pick: { name: string; text: string }): Promise<Beatmap> {
  const bm = parseOsu(pick.text)
  bm.difficulties = difficulties
  bm.zip = zip
  const find = (name: string) => Object.values(zip.files).find((f) => f.name.toLowerCase() === name.toLowerCase().replace(/\\/g, '/'))
  const audioName = /AudioFilename\s*:\s*(.+)/.exec(pick.text)?.[1]?.trim()
  if (audioName) {
    const f = find(audioName)
    if (f) bm.audio = new Blob([await f.async('uint8array') as BlobPart], { type: audioName.toLowerCase().endsWith('.ogg') ? 'audio/ogg' : 'audio/mpeg' })
  }
  const bg = /^\s*0\s*,\s*0\s*,\s*"([^"]+)"/m.exec(pick.text)?.[1]
  if (bg) {
    const f = find(bg)
    if (f) bm.background = new Blob([await f.async('uint8array') as BlobPart])
  }
  return bm
}

export function difficultyLabel(text: string): string {
  const v = /^Version\s*:\s*(.+)$/m.exec(text)?.[1]?.trim() ?? '?'
  const mode = parseInt(/^Mode\s*:\s*(\d)/m.exec(text)?.[1] ?? '0', 10)
  const cs = /^CircleSize\s*:\s*([\d.]+)/m.exec(text)?.[1]
  return `${v} · ${['osu!', 'taiko', 'catch', `mania ${cs ?? ''}K`][mode] ?? 'osu!'}`
}

// ---------- ruleset conversion (rough, preview-only) ----------

/** Mania objects for a key count, from any map. */
export function toMania(bm: Beatmap, keys: number): HitObject[] {
  if (bm.mode === 3 && Math.round(bm.cs) === keys) return bm.objects
  let lastCol = -1
  return bm.objects.map((o, i) => {
    let column: number
    if (bm.mode === 3 && o.column !== undefined) column = Math.min(keys - 1, Math.floor((o.column * keys) / Math.max(1, Math.round(bm.cs))))
    else {
      column = Math.min(keys - 1, Math.floor((o.x / 512) * keys))
      if (column === lastCol && bm.objects[i - 1] && o.time - bm.objects[i - 1].time < 120) column = (column + 1) % keys
    }
    lastCol = column
    const hold = o.kind === 'slider' || o.kind === 'spinner' || o.kind === 'hold'
    return { ...o, kind: hold && o.endTime - o.time > 60 ? 'hold' : 'circle', column }
  })
}

export interface CatchObject {
  kind: 'fruit' | 'droplet' | 'tiny' | 'banana'
  x: number
  time: number
  comboIndex: number
  /** fruit variant index 0..3 */
  variant: number
  hyper?: boolean
}

export function toCatch(bm: Beatmap): CatchObject[] {
  const out: CatchObject[] = []
  let v = 0
  const fruit = (x: number, time: number, ci: number) => out.push({ kind: 'fruit', x, time, comboIndex: ci, variant: v++ % 4 })
  let seed = 1
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (const o of bm.objects) {
    if (bm.mode === 3) {
      fruit(((o.column ?? 0) + 0.5) * (512 / Math.max(1, Math.round(bm.cs))), o.time, o.comboIndex)
      continue
    }
    if (o.kind === 'circle' || o.kind === 'hold') fruit(o.x, o.time, o.comboIndex)
    else if (o.kind === 'slider') {
      const s = o.slider!
      fruit(o.x, o.time, o.comboIndex)
      const tickEvery = Math.max(60, s.spanDuration / Math.max(1, Math.round(s.length / 40)))
      for (let t = o.time + tickEvery; t < o.endTime - 20; t += tickEvery) {
        const [x] = pointAt(s, sliderProgress(o, t))
        const big = Math.round((t - o.time) / tickEvery) % 4 === 0
        out.push({ kind: big ? 'droplet' : 'tiny', x, time: t, comboIndex: o.comboIndex, variant: 0 })
      }
      for (let r = 1; r <= s.repeats; r++) {
        const t = o.time + r * s.spanDuration
        const [x] = pointAt(s, r % 2 === 1 ? 1 : 0)
        fruit(x, t, o.comboIndex)
      }
    } else if (o.kind === 'spinner') {
      for (let t = o.time; t <= o.endTime; t += 70) out.push({ kind: 'banana', x: rnd() * 512, time: t, comboIndex: o.comboIndex, variant: 0 })
    }
  }
  return out.sort((a, b) => a.time - b.time)
}
