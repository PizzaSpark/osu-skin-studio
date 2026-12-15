import { decode } from '@/lib/image'
import { resolveFrames, resolveImage, type Skin } from '@/lib/skin'

export interface Tex {
  img: ImageBitmap
  /** texture pixels per "1x" pixel (2 for @2x) */
  scale: number
  /** size in 1x pixels */
  w: number
  h: number
}

type Entry = Tex | null | 'loading'

/** Lazily decodes skin textures; misses return undefined until loaded (the render loop redraws). */
export class Textures {
  private cache = new Map<string, Entry>()
  private frameCache = new Map<string, Tex[] | 'loading'>()
  private tints = new WeakMap<ImageBitmap, Map<string, OffscreenCanvas>>()
  readonly skin: Skin | undefined

  constructor(skin: Skin | undefined) {
    this.skin = skin
  }

  private load(key: string, r: { file: { data: Uint8Array; path: string }; scale: number }) {
    this.cache.set(key, 'loading')
    decode(r.file.data, r.file.path).then((img) => {
      this.cache.set(key, img ? { img, scale: r.scale, w: img.width / r.scale, h: img.height / r.scale } : null)
    })
  }

  /** Single texture by element name (folder paths allowed). */
  get(name: string): Tex | undefined {
    if (!name) return undefined
    const key = name.toLowerCase()
    const e = this.cache.get(key)
    if (e === undefined) {
      const r = resolveImage(this.skin, name)
      if (!r) {
        this.cache.set(key, null)
        return undefined
      }
      this.load(key, r)
      return undefined
    }
    return e === 'loading' || e === null ? undefined : e
  }

  /** First texture that exists in a fallback chain. */
  first(...names: string[]): Tex | undefined {
    for (const n of names) {
      if (this.exists(n)) return this.get(n)
    }
    return undefined
  }

  exists(name: string): boolean {
    const e = this.cache.get(name.toLowerCase())
    if (e === null) return false
    if (e !== undefined) return true
    return !!resolveImage(this.skin, name)
  }

  /** Animation frames (`name-0`…, or `name0`… with sep ''), falling back to the single texture. */
  frames(name: string, sep = '-'): Tex[] {
    const key = `${name.toLowerCase()}|${sep}`
    const e = this.frameCache.get(key)
    if (e && e !== 'loading') return e
    if (e === 'loading') return []
    const rs = resolveFrames(this.skin, name, sep)
    if (!rs.length) {
      this.frameCache.set(key, [])
      return []
    }
    this.frameCache.set(key, 'loading')
    Promise.all(rs.map((r) => decode(r.file.data, r.file.path))).then((imgs) => {
      this.frameCache.set(
        key,
        imgs.flatMap((img, i) => (img ? [{ img, scale: rs[i].scale, w: img.width / rs[i].scale, h: img.height / rs[i].scale }] : [])),
      )
    })
    return []
  }

  /** Multiply-tinted copy of a texture (cached). */
  tinted(t: Tex, rgb: [number, number, number]): CanvasImageSource {
    if (rgb[0] === 255 && rgb[1] === 255 && rgb[2] === 255) return t.img
    let m = this.tints.get(t.img)
    if (!m) {
      m = new Map()
      this.tints.set(t.img, m)
    }
    const k = rgb.join(',')
    let c = m.get(k)
    if (!c) {
      c = new OffscreenCanvas(t.img.width, t.img.height)
      const ctx = c.getContext('2d')!
      ctx.drawImage(t.img, 0, 0)
      ctx.globalCompositeOperation = 'multiply'
      ctx.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`
      ctx.fillRect(0, 0, c.width, c.height)
      ctx.globalCompositeOperation = 'destination-in'
      ctx.drawImage(t.img, 0, 0)
      m.set(k, c)
    }
    return c
  }
}

/** Draw a texture centred (or by origin) at x,y with a uniform scale of 1x-pixels → screen pixels. */
export function drawTex(
  ctx: CanvasRenderingContext2D,
  tex: Tex,
  src: CanvasImageSource,
  x: number,
  y: number,
  k: number,
  opts: { ox?: number; oy?: number; rot?: number; alpha?: number; sx?: number; sy?: number } = {},
) {
  const w = tex.w * k * (opts.sx ?? 1)
  const h = tex.h * k * (opts.sy ?? 1)
  const ox = opts.ox ?? 0.5
  const oy = opts.oy ?? 0.5
  const a = opts.alpha ?? 1
  if (a <= 0) return
  ctx.save()
  ctx.globalAlpha *= a
  ctx.translate(x, y)
  if (opts.rot) ctx.rotate(opts.rot)
  ctx.drawImage(src, -w * ox, -h * oy, w, h)
  ctx.restore()
}
