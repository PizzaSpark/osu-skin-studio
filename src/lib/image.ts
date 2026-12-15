// Image decoding, caching and the recolour tools.

import type { SkinFile } from './skin'

const bitmapCache = new WeakMap<Uint8Array, Promise<ImageBitmap | null>>()
const urlCache = new WeakMap<Uint8Array, string>()

export function mimeOf(path: string) {
  const p = path.toLowerCase()
  if (p.endsWith('.png')) return 'image/png'
  if (p.endsWith('.jpg') || p.endsWith('.jpeg')) return 'image/jpeg'
  if (p.endsWith('.wav')) return 'audio/wav'
  if (p.endsWith('.ogg')) return 'audio/ogg'
  if (p.endsWith('.mp3')) return 'audio/mpeg'
  return 'application/octet-stream'
}

export function fileUrl(f: SkinFile): string {
  let u = urlCache.get(f.data)
  if (!u) {
    u = URL.createObjectURL(new Blob([f.data as BlobPart], { type: mimeOf(f.path) }))
    urlCache.set(f.data, u)
  }
  return u
}

export function decode(data: Uint8Array, path = 'x.png'): Promise<ImageBitmap | null> {
  let p = bitmapCache.get(data)
  if (!p) {
    p = createImageBitmap(new Blob([data as BlobPart], { type: mimeOf(path) })).catch(() => null)
    bitmapCache.set(data, p)
  }
  return p
}

export async function toImageData(data: Uint8Array, path: string): Promise<ImageData | null> {
  const bmp = await decode(data, path)
  if (!bmp) return null
  const c = new OffscreenCanvas(bmp.width, bmp.height)
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bmp, 0, 0)
  return ctx.getImageData(0, 0, bmp.width, bmp.height)
}

export async function encodePng(img: ImageData): Promise<Uint8Array> {
  const c = new OffscreenCanvas(img.width, img.height)
  c.getContext('2d')!.putImageData(img, 0, 0)
  const blob = await c.convertToBlob({ type: 'image/png' })
  return new Uint8Array(await blob.arrayBuffer())
}

// ---------- colour maths ----------

export type RGB = [number, number, number]

export function hexToRgb(hex: string): RGB {
  const h = hex.replace('#', '')
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function rgbToHex([r, g, b]: RGB | number[]): string {
  return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
}

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255
  g /= 255
  b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h: number
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0)
  else if (max === g) h = (b - r) / d + 2
  else h = (r - g) / d + 4
  return [h * 60, s, l]
}

export function hslToRgb(h: number, s: number, l: number): RGB {
  h = ((h % 360) + 360) % 360
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = l - c / 2
  let r = 0,
    g = 0,
    b = 0
  if (h < 60) [r, g, b] = [c, x, 0]
  else if (h < 120) [r, g, b] = [x, c, 0]
  else if (h < 180) [r, g, b] = [0, c, x]
  else if (h < 240) [r, g, b] = [0, x, c]
  else if (h < 300) [r, g, b] = [x, 0, c]
  else [r, g, b] = [c, 0, x]
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255]
}

function hueDist(a: number, b: number) {
  const d = Math.abs(a - b) % 360
  return d > 180 ? 360 - d : d
}

// ---------- recolour operations ----------

export type RecolourOp =
  | {
      kind: 'hue'
      /** Hue to replace, from a picked colour. */
      from: string
      to: string
      /** ± degrees around `from` that count as a match. */
      tolerance: number
      /** Ignore pixels less saturated than this (0..1): greys stay grey. */
      minSaturation: number
      /** Also move saturation/lightness toward the target colour (0..1). */
      matchTone: number
    }
  | {
      kind: 'dark'
      to: string
      /** Pixels whose brightest channel is at or below this are "black" (dark tints like 16,0,16 included). */
      threshold: number
      /** Soft edge above the threshold, so anti-aliased edges blend. */
      softness: number
      /** Keep the original shading (dark stays darker than mid tones). */
      keepShading: boolean
    }
  | {
      kind: 'colorize'
      to: string
      /** 0..1: how much of the original colour is replaced. */
      amount: number
    }
  | { kind: 'tint'; to: string }
  | { kind: 'adjust'; hue: number; saturation: number; brightness: number }

export interface RecolourOptions {
  /** Leave white / near-white pixels (outlines, shines) untouched. */
  keepWhites: boolean
  /** Minimum channel value for a pixel to count as white. */
  whiteThreshold: number
}

export const DEFAULT_OPTIONS: RecolourOptions = { keepWhites: true, whiteThreshold: 215 }

export function recolour(src: ImageData, op: RecolourOp, opts: RecolourOptions = DEFAULT_OPTIONS): ImageData {
  const out = new ImageData(new Uint8ClampedArray(src.data), src.width, src.height)
  const d = out.data
  const to = 'to' in op ? hexToRgb(op.to) : ([0, 0, 0] as RGB)
  const [toH, toS, toL] = rgbToHsl(...to)
  const fromHsl = op.kind === 'hue' ? rgbToHsl(...hexToRgb(op.from)) : [0, 0, 0]

  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3]
    if (a === 0) continue
    const r = d[i],
      g = d[i + 1],
      b = d[i + 2]
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    if (opts.keepWhites && min >= opts.whiteThreshold && max - min < 40) continue

    let nr = r,
      ng = g,
      nb = b
    switch (op.kind) {
      case 'hue': {
        const [h, s, l] = rgbToHsl(r, g, b)
        if (s < op.minSaturation) break
        const dist = hueDist(h, fromHsl[0])
        if (dist > op.tolerance) break
        // Feather the last 25% of the tolerance band.
        const edge = op.tolerance * 0.75
        const w = dist <= edge ? 1 : 1 - (dist - edge) / Math.max(1, op.tolerance - edge)
        const nh = toH + (h - fromHsl[0])
        const ns = Math.min(1, s + (toS - fromHsl[1]) * op.matchTone)
        const nl = Math.min(1, Math.max(0, l + (toL - fromHsl[2]) * op.matchTone))
        const [cr, cg, cb] = hslToRgb(nh, Math.max(0, ns), nl)
        nr = r + (cr - r) * w
        ng = g + (cg - g) * w
        nb = b + (cb - b) * w
        break
      }
      case 'dark': {
        const t = op.threshold
        if (max > t + op.softness) break
        const w = max <= t ? 1 : 1 - (max - t) / Math.max(1, op.softness)
        let [cr, cg, cb] = to
        if (op.keepShading) {
          // 0 → target colour, threshold → slightly lighter target.
          const f = 0.85 + 0.15 * Math.min(1, max / Math.max(1, t))
          cr *= f
          cg *= f
          cb *= f
        }
        nr = r + (cr - r) * w
        ng = g + (cg - g) * w
        nb = b + (cb - b) * w
        break
      }
      case 'colorize': {
        const [, , l] = rgbToHsl(r, g, b)
        // Keep lightness; take target hue and saturation. Map mid-grey to the target's own lightness.
        const nl = l < 0.5 ? (l / 0.5) * toL : toL + ((l - 0.5) / 0.5) * (1 - toL)
        const [cr, cg, cb] = hslToRgb(toH, toS, nl)
        nr = r + (cr - r) * op.amount
        ng = g + (cg - g) * op.amount
        nb = b + (cb - b) * op.amount
        break
      }
      case 'tint': {
        nr = (r * to[0]) / 255
        ng = (g * to[1]) / 255
        nb = (b * to[2]) / 255
        break
      }
      case 'adjust': {
        const [h, s, l] = rgbToHsl(r, g, b)
        const [cr, cg, cb] = hslToRgb(h + op.hue, Math.min(1, Math.max(0, s * op.saturation)), Math.min(1, Math.max(0, l * op.brightness)))
        nr = cr
        ng = cg
        nb = cb
        break
      }
    }
    d[i] = nr
    d[i + 1] = ng
    d[i + 2] = nb
  }
  return out
}

/** Most common saturated hues in an image, for one-click "replace this colour". */
export function dominantColours(img: ImageData, count = 6): string[] {
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>()
  const d = img.data
  const step = Math.max(4, Math.floor(d.length / 4 / 40000) * 4)
  for (let i = 0; i < d.length; i += step) {
    if (d[i + 3] < 128) continue
    const [h, s, l] = rgbToHsl(d[i], d[i + 1], d[i + 2])
    let key: number
    if (s < 0.15 || l < 0.08 || l > 0.94) key = 1000 + Math.round(l * 4) // neutrals
    else key = Math.round(h / 15)
    const b = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 }
    b.n++
    b.r += d[i]
    b.g += d[i + 1]
    b.b += d[i + 2]
    buckets.set(key, b)
  }
  return [...buckets.values()]
    .sort((a, b) => b.n - a.n)
    .slice(0, count)
    .map((b) => rgbToHex([b.r / b.n, b.g / b.n, b.b / b.n]))
}

export const PALETTE: { name: string; hex: string }[] = [
  { name: 'Teto red', hex: '#E82E4A' },
  { name: 'Miku teal', hex: '#39C5BB' },
  { name: 'Aqua Splash', hex: '#85CED1' },
  { name: 'Deep blue', hex: '#1E5AA8' },
  { name: 'White', hex: '#FFFFFF' },
  { name: 'osu! pink', hex: '#FF66AA' },
  { name: 'Gold', hex: '#FFC64B' },
  { name: 'Violet', hex: '#8E6CFF' },
]

export function describeOp(op: RecolourOp): string {
  switch (op.kind) {
    case 'hue':
      return `replace ${op.from} → ${op.to}`
    case 'dark':
      return `black → ${op.to}`
    case 'colorize':
      return `colorize ${op.to}`
    case 'tint':
      return `tint ${op.to}`
    case 'adjust':
      return `adjust`
  }
}
