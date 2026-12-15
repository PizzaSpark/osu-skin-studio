// osu!mania autoplay renderer using the [Mania] layout of the skin (legacy rendering).

import type { HitObject } from '@/lib/beatmap'
import type { RGBA } from '@/lib/ini'
import { maniaLayout, partChain, type ManiaLayout } from '@/lib/mania'
import { clamp01, drawDigits, frameAt, rgbStr, type Frame } from './common'
import { MANIA_MISS_MS, maniaResults, type ManiaResult } from './results'
import { drawTex, type Tex } from './textures'

export interface ManiaOptions {
  keys: number
  /** ms for a note to travel from the top of the screen to the hit position */
  scrollMs: number
  /** Include 300s, 200s, 100s, 50s and misses instead of a perfect play. */
  mixed: boolean
}

const layoutCache = new WeakMap<object, Map<number, ManiaLayout>>()
function layout(f: Frame, keys: number): ManiaLayout {
  const skin = f.tex.skin ?? {}
  let m = layoutCache.get(skin)
  if (!m) {
    m = new Map()
    layoutCache.set(skin, m)
  }
  let l = m.get(keys)
  if (!l) {
    l = maniaLayout(f.tex.skin, keys)
    m.set(keys, l)
  }
  return l
}

const rgba = (c: RGBA) => `rgba(${c[0]},${c[1]},${c[2]},${c[3] / 255})`

export function renderMania(f: Frame, objects: HitObject[], opt: ManiaOptions) {
  const { ctx, tex, t, W, H } = f
  const L = layout(f, opt.keys)
  const keys = opt.keys
  const m = H / 480
  const k = H / 768
  const results = opt.mixed ? maniaResults(objects) : undefined
  const missed = (o: HitObject) => results?.get(o) === 'Hit0'

  // column x positions (stage centred, like lazer)
  const widths = L.columnWidth.map((w) => w * m)
  const spacing = L.columnSpacing.map((s) => s * m)
  const stageW = widths.reduce((a, b) => a + b, 0) + spacing.reduce((a, b) => a + b, 0)
  const x0 = (W - stageW) / 2
  const colX: number[] = []
  let cx = x0
  for (let i = 0; i < keys; i++) {
    colX.push(cx)
    cx += widths[i] + (spacing[i] ?? 0)
  }
  const hitY = L.hitPosition * m
  const speed = hitY / opt.scrollMs // px per ms

  // which columns are pressed right now (autoplay)
  const pressed: { on: boolean; since: number; release: number }[] = Array.from({ length: keys }, () => ({ on: false, since: -1e9, release: -1e9 }))
  for (const o of objects) {
    const c = o.column ?? 0
    if (c >= keys || missed(o)) continue
    const end = o.kind === 'hold' ? o.endTime : o.time + 70
    if (o.time <= t) {
      if (t <= end) pressed[c] = { on: true, since: o.time, release: end }
      else if (end > pressed[c].release && !pressed[c].on) pressed[c] = { on: false, since: o.time, release: end }
    }
  }

  // ---- stage background & column colours
  for (let i = 0; i < keys; i++) {
    ctx.fillStyle = rgba(L.colour[i])
    ctx.fillRect(colX[i], 0, widths[i], H)
  }
  const stageL = tex.get(L.stageLeft)
  if (stageL) drawTex(ctx, stageL, stageL.img, x0, 0, k, { ox: 1, oy: 0, sy: H / (stageL.h * k) })
  const stageR = tex.get(L.stageRight)
  if (stageR) drawTex(ctx, stageR, stageR.img, x0 + stageW, 0, k, { ox: 0, oy: 0, sy: H / (stageR.h * k) })
  if (!stageL && !stageR) {
    ctx.fillStyle = 'rgba(255,255,255,0.25)'
    ctx.fillRect(x0 - 2, 0, 2, H)
    ctx.fillRect(x0 + stageW, 0, 2, H)
  }
  // column lines
  if (L.colourColumnLine[3] > 0) {
    ctx.fillStyle = rgba(L.colourColumnLine)
    for (let i = 0; i <= keys; i++) {
      const lw = (L.columnLineWidth[i] ?? 2) * m * 0.5
      if (lw <= 0) continue
      const x = i < keys ? colX[i] : x0 + stageW
      ctx.fillRect(x - lw / 2, 0, lw, hitY)
    }
  }

  // stage lights (key-down glow per column)
  const lightFrames = tex.frames(L.stageLight)
  for (let i = 0; i < keys; i++) {
    const p = pressed[i]
    const since = p.on ? 0 : t - p.release
    if (!p.on && since > 160) continue
    const a = p.on ? 1 : 1 - since / 160
    const light = frameAt(lightFrames, t - p.since, 60, false)
    const c = L.colourLight[i]
    if (light) {
      const sx = widths[i] / (light.w * k)
      drawTex(ctx, light, tex.tinted(light, [c[0], c[1], c[2]]), colX[i], L.lightPosition * m, k, { ox: 0, oy: 1, sx, alpha: a })
    } else {
      const grd = ctx.createLinearGradient(0, hitY - 180 * m, 0, hitY)
      grd.addColorStop(0, rgbStr([c[0], c[1], c[2]], 0))
      grd.addColorStop(1, rgbStr([c[0], c[1], c[2]], 0.45 * a))
      ctx.fillStyle = grd
      ctx.fillRect(colX[i], hitY - 180 * m, widths[i], 180 * m)
    }
  }

  // stage hint / judgement line
  const hint = tex.get(L.stageHint)
  if (hint) drawTex(ctx, hint, hint.img, x0, hitY, k, { ox: 0, oy: 0.5, sx: stageW / (hint.w * k) })
  else if (L.judgementLine) {
    ctx.fillStyle = rgba(L.colourJudgementLine)
    ctx.fillRect(x0, hitY - 1, stageW, 2)
  }

  const keysLayer = () => {
    for (let i = 0; i < keys; i++) {
      const name = partChain(L.section, pressed[i].on ? 'keyD' : 'key', i, keys)[0]
      const kt = tex.get(name) ?? (pressed[i].on ? tex.get(partChain(L.section, 'key', i, keys)[0]) : undefined)
      if (kt) {
        const sx = widths[i] / (kt.w * k)
        drawTex(ctx, kt, kt.img, colX[i], H, k, { ox: 0, oy: 1, sx, sy: sx })
      } else {
        ctx.fillStyle = pressed[i].on ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.12)'
        ctx.fillRect(colX[i] + 2, hitY + 6, widths[i] - 4, H - hitY - 10)
      }
    }
  }
  if (L.keysUnderNotes) keysLayer()

  // ---- notes
  const noteH = (tx: Tex, i: number) => {
    const base = L.widthForNoteHeightScale > 0 ? L.widthForNoteHeightScale * m : Math.min(...widths)
    void i
    return base * (tx.h / tx.w)
  }
  const top = -40
  for (const o of objects) {
    const c = o.column ?? 0
    if (c >= keys) continue
    const yStart = hitY - (o.time - t) * speed
    const yEnd = hitY - (o.endTime - t) * speed
    if (o.kind === 'hold') {
      if (t > o.endTime + 50) continue
      if (yStart < top) continue
      const holding = t >= o.time && t <= o.endTime
      const headY = holding ? hitY : yStart
      const body = frameAt(tex.frames(partChain(L.section, 'body', c, keys)[0]), t - o.time, 30)
      const head = tex.first(...partChain(L.section, 'head', c, keys))
      const tail = tex.first(...partChain(L.section, 'tail', c, keys))
      const headH = head ? noteH(head, c) : 20 * m
      const tailH = tail ? noteH(tail, c) : 0
      const bodyTop = yEnd - tailH / 2
      const bodyBottom = headY - headH / 2
      if (body && bodyBottom > bodyTop) {
        const sx = widths[c] / (body.w * k)
        const h = bodyBottom - bodyTop
        ctx.save()
        ctx.globalAlpha = holding ? 1 : 0.9
        if (L.noteBodyStyle === 0) ctx.drawImage(body.img, colX[c], bodyTop, widths[c], h)
        else {
          const segH = body.h * k * sx
          ctx.beginPath()
          ctx.rect(colX[c], bodyTop, widths[c], h)
          ctx.clip()
          for (let y = bodyBottom - segH; y > bodyTop - segH; y -= segH) ctx.drawImage(body.img, colX[c], y, widths[c], segH)
        }
        ctx.restore()
      } else if (bodyBottom > bodyTop) {
        ctx.fillStyle = rgba(L.colourHold)
        ctx.fillRect(colX[c] + widths[c] * 0.15, bodyTop, widths[c] * 0.7, bodyBottom - bodyTop)
      }
      if (tail && tail !== head) {
        const sx = widths[c] / (tail.w * k)
        const flip = !tex.exists(partChain(L.section, 'tail', c, keys)[0])
        drawTex(ctx, tail, tail.img, colX[c], yEnd, k, { ox: 0, oy: 1, sx, sy: flip ? -sx : sx })
      }
      if (head) drawTex(ctx, head, head.img, colX[c], headY, k, { ox: 0, oy: 1, sx: widths[c] / (head.w * k), sy: noteH(head, c) / (head.h * k) })
      else noteFallback(ctx, colX[c], headY, widths[c], m)
    } else {
      // missed notes carry on past the line
      if ((t > o.time && !missed(o)) || yStart < top || yStart > H + 50) continue
      const nt = frameAt(tex.frames(partChain(L.section, 'note', c, keys)[0]), t, 12)
      if (nt) {
        const sx = widths[c] / (nt.w * k)
        drawTex(ctx, nt, nt.img, colX[c], yStart, k, { ox: 0, oy: 1, sx, sy: noteH(nt, c) / (nt.h * k) })
      } else noteFallback(ctx, colX[c], yStart, widths[c], m)
    }
  }

  if (!L.keysUnderNotes) keysLayer()

  // lighting bursts
  const lightN = tex.frames(L.lightingN)
  const lightL = tex.frames(L.lightingL)
  for (const o of objects) {
    const c = o.column ?? 0
    if (c >= keys || t < o.time || missed(o)) continue
    const holding = o.kind === 'hold' && t <= o.endTime
    const since = holding ? t - o.time : t - (o.kind === 'hold' ? o.endTime : o.time)
    const frames = holding && lightL.length ? lightL : lightN
    if (!frames.length) continue
    const dur = (frames.length / L.lightFramePerSecond) * 1000
    if (!holding && since > Math.max(dur, 120)) continue
    const fr = holding ? frameAt(frames, since, L.lightFramePerSecond) : frameAt(frames, since, L.lightFramePerSecond, false)
    if (!fr) continue
    const sc = Math.min(2, widths[c] / (30 * m))
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    drawTex(ctx, fr, fr.img, colX[c] + widths[c] / 2, hitY, k * sc, { alpha: holding ? 1 : 1 - clamp01(since / Math.max(dur, 120)) * 0.5 })
    ctx.restore()
  }

  // judgement
  let lastHit = -1
  let last: ManiaResult = 'Hit300g'
  let lastBreak = -1
  const judge = (time: number, r: ManiaResult) => {
    if (time < lastHit || (time === lastHit && r === 'Hit300g')) return
    lastHit = time
    last = r
  }
  const finished: number[] = []
  for (const o of objects) {
    const r = results?.get(o) ?? 'Hit300g'
    const e = r === 'Hit0' ? o.time + MANIA_MISS_MS : o.kind === 'hold' ? o.endTime : o.time
    if (o.kind === 'hold' && o.time <= t) judge(o.time, r)
    if (e > t) continue
    judge(e, r)
    if (r === 'Hit0') lastBreak = Math.max(lastBreak, e)
    else finished.push(e)
  }
  const combo = finished.filter((e) => e > lastBreak).length
  if (lastHit >= 0 && t - lastHit < 400) {
    const j = frameAt(tex.frames(L.hit[last]), t - lastHit, 20, false) ?? (last === 'Hit300g' ? tex.get(L.hit.Hit300) : undefined)
    const u = (t - lastHit) / 400
    if (j) drawTex(ctx, j, j.img, x0 + stageW / 2, L.scorePosition * m, k, { alpha: u > 0.7 ? 1 - (u - 0.7) / 0.3 : 1, sx: 1 + 0.15 * (1 - Math.min(1, u * 5)), sy: 1 + 0.15 * (1 - Math.min(1, u * 5)) })
  }
  if (combo > 0) drawDigits(f, String(combo), f.cfg.comboPrefix, f.cfg.comboOverlap, x0 + stageW / 2, L.comboPosition * m, k, 'center', 0.9)
}

function noteFallback(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, m: number) {
  ctx.fillStyle = 'rgba(255,255,255,0.9)'
  ctx.fillRect(x + 2, y - 12 * m, w - 4, 12 * m)
}
