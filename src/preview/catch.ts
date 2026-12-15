// osu!catch autoplay renderer (legacy fruits, droplets, bananas and catcher).

import type { CatchObject } from '@/lib/beatmap'
import { clamp01, drawDigits, frameAt, rgbStr, type Frame } from './common'
import { preemptOf } from './std'
import { drawTex } from './textures'

const FRUITS = ['fruit-pear', 'fruit-grapes', 'fruit-apple', 'fruit-orange']
const FALLBACK = ['#9be36b', '#a66cff', '#ff5b5b', '#ffa94d']

export interface CatchState {
  facing: 1 | -1
  lastX: number
}
export const newCatchState = (): CatchState => ({ facing: 1, lastX: 256 })

export function renderCatch(f: Frame, objs: CatchObject[], cs: number, ar: number, st: CatchState) {
  const { ctx, tex, t, W, H, cfg } = f
  const s = Math.min(W / 640, H / 480)
  const ox = (W - 512 * s) / 2
  const plateY = H * 0.8
  const topY = 0
  const preempt = preemptOf(ar)
  const objScale = (1 - (0.7 * (cs - 5)) / 5) / 2 // lazer CatchHitObject scale
  const fk = objScale * s * 1.0 // 1x texture px → screen
  const X = (x: number) => ox + x * s
  const yAt = (time: number) => plateY - ((time - t) / preempt) * (plateY - topY)

  // catcher position: move between caught objects
  const caught = objs.filter((o) => o.kind !== 'banana' || true)
  let i = caught.findIndex((o) => o.time > t)
  if (i === -1) i = caught.length
  const prev = caught[i - 1],
    next = caught[i]
  let cx = 256
  if (prev && next) {
    const u = clamp01((t - prev.time) / Math.max(1, next.time - prev.time))
    const e = Math.min(1, u * 1.6)
    cx = prev.x + (next.x - prev.x) * e
  } else if (prev) cx = prev.x
  else if (next) cx = next.x
  if (Math.abs(cx - st.lastX) > 0.5) st.facing = cx > st.lastX ? 1 : -1
  st.lastX = cx

  // objects
  let combo = 0
  for (const o of objs) {
    if (o.time <= t) {
      if (o.kind !== 'tiny' && o.kind !== 'banana') combo++
      continue
    }
    if (o.time - t > preempt) break
    const y = yAt(o.time)
    const x = X(o.x)
    const col = cfg.combo[o.comboIndex % cfg.combo.length]
    if (o.kind === 'fruit') {
      const name = FRUITS[o.variant % 4]
      const base = tex.get(name)
      const over = tex.get(`${name}-overlay`)
      if (base) drawTex(ctx, base, tex.tinted(base, col), x, y, fk)
      else {
        ctx.fillStyle = FALLBACK[o.variant % 4]
        ctx.beginPath()
        ctx.arc(x, y, 50 * fk, 0, Math.PI * 2)
        ctx.fill()
      }
      if (over) drawTex(ctx, over, over.img, x, y, fk)
    } else if (o.kind === 'droplet' || o.kind === 'tiny') {
      const d = tex.get('fruit-drop')
      const sc = o.kind === 'tiny' ? 0.5 : 0.8
      if (d) drawTex(ctx, d, tex.tinted(d, col), x, y, fk * sc, { rot: (o.time / 300) % (Math.PI * 2) })
      else {
        ctx.fillStyle = rgbStr(col)
        ctx.beginPath()
        ctx.arc(x, y, 18 * fk * sc * 1.6, 0, Math.PI * 2)
        ctx.fill()
      }
    } else {
      const b = tex.get('fruit-bananas')
      const bo = tex.get('fruit-bananas-overlay')
      const tint: [number, number, number] = [255, 240 - (o.time % 3) * 40, 0]
      if (b) drawTex(ctx, b, tex.tinted(b, tint), x, y, fk * 0.6, { rot: o.time / 200 })
      else {
        ctx.fillStyle = '#ffe14d'
        ctx.beginPath()
        ctx.ellipse(x, y, 30 * fk, 14 * fk, o.time / 200, 0, Math.PI * 2)
        ctx.fill()
      }
      if (bo) drawTex(ctx, bo, bo.img, x, y, fk * 0.6, { rot: o.time / 200 })
    }
  }

  // catcher
  const cat = (() => {
    const idle = tex.frames('fruit-catcher-idle')
    if (idle.length) return frameAt(idle, t, 10)
    return tex.get('fruit-ryuuta')
  })()
  const catX = X(cx)
  const catK = fk
  if (cat) drawTex(ctx, cat, cat.img, catX, plateY - 6 * s, catK, { ox: 0.5, oy: 0, sx: st.facing })
  else {
    ctx.fillStyle = '#e8e3ff'
    ctx.fillRect(catX - 70 * fk, plateY - 4, 140 * fk, 14 * fk)
    ctx.fillStyle = '#8f82d6'
    ctx.fillRect(catX - 40 * fk, plateY + 10 * fk, 80 * fk, 120 * fk)
  }
  // freshly caught fruit sits on the plate for a moment
  for (const o of objs) {
    if (o.time > t || t - o.time > 220 || o.kind === 'tiny') continue
    const name = o.kind === 'fruit' ? FRUITS[o.variant % 4] : o.kind === 'banana' ? 'fruit-bananas' : 'fruit-drop'
    const tx = tex.get(name)
    if (!tx) continue
    const col = cfg.combo[o.comboIndex % cfg.combo.length]
    drawTex(ctx, tx, tex.tinted(tx, col), catX + (o.x - cx) * s * 0.3, plateY - 10 * s, fk * 0.5, { alpha: 1 - (t - o.time) / 220 })
  }
  if (combo > 0) drawDigits(f, String(combo), cfg.comboPrefix, cfg.comboOverlap, ox + 20 * s, H * 0.55, H / 768, 'left', 0.8)
}
