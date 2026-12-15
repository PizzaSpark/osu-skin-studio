import type { SkinConfig, RGB } from './config'
import { drawTex, type Textures } from './textures'

export interface Frame {
  ctx: CanvasRenderingContext2D
  W: number
  H: number
  t: number
  tex: Textures
  cfg: SkinConfig
  /** Shared scratch canvas the size of the frame (for slider bodies). */
  layer: CanvasRenderingContext2D
}

export const rgbStr = (c: RGB, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`

export function shade(c: RGB, f: number): RGB {
  return [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f)]
}

/**
 * Draw a number with skin digit images (`prefix-0`…`prefix-9`, `prefix-x`, `prefix-comma`).
 * Returns false when the digits are missing so callers can fall back to text.
 */
export function drawDigits(
  f: Frame,
  text: string,
  prefix: string,
  overlap: number,
  x: number,
  y: number,
  k: number,
  align: 'left' | 'center' | 'right',
  alpha = 1,
): boolean {
  const map: Record<string, string> = { x: 'x', ',': 'comma', '.': 'dot', '%': 'percent' }
  const texs = [...text].map((ch) => f.tex.get(`${prefix}-${map[ch] ?? ch}`))
  if (texs.some((t) => !t)) {
    if (!f.tex.exists(`${prefix}-0`)) {
      f.ctx.save()
      f.ctx.globalAlpha = alpha
      f.ctx.fillStyle = 'white'
      f.ctx.font = `600 ${Math.round(40 * k)}px Torus, Outfit, sans-serif`
      f.ctx.textAlign = align
      f.ctx.textBaseline = 'middle'
      f.ctx.fillText(text, x, y)
      f.ctx.restore()
    }
    return false
  }
  const widths = texs.map((t) => t!.w * k)
  const total = widths.reduce((a, b) => a + b, 0) - overlap * k * (texs.length - 1)
  let cx = align === 'left' ? x : align === 'center' ? x - total / 2 : x - total
  texs.forEach((t, i) => {
    drawTex(f.ctx, t!, t!.img, cx, y, k, { ox: 0, oy: 0.5, alpha })
    cx += widths[i] - overlap * k
  })
  return true
}

/** Pick a frame of an animation at time `t` since start. */
export function frameAt<T>(frames: T[], elapsed: number, fps: number, loop = true): T | undefined {
  if (!frames.length) return undefined
  const i = Math.floor((Math.max(0, elapsed) / 1000) * fps)
  return frames[loop ? i % frames.length : Math.min(frames.length - 1, i)]
}

export function clamp01(v: number) {
  return Math.max(0, Math.min(1, v))
}

export function background(f: Frame, bg?: ImageBitmap | null, dim = 0.75) {
  const { ctx, W, H } = f
  if (bg) {
    const s = Math.max(W / bg.width, H / bg.height)
    ctx.drawImage(bg, (W - bg.width * s) / 2, (H - bg.height * s) / 2, bg.width * s, bg.height * s)
    ctx.fillStyle = `rgba(0,0,0,${dim})`
    ctx.fillRect(0, 0, W, H)
  } else {
    const g = ctx.createLinearGradient(0, 0, W, H)
    g.addColorStop(0, '#1c1a2b')
    g.addColorStop(1, '#0d0c15')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
  }
}
