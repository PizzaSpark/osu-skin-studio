// osu!standard autoplay renderer approximating lazer's legacy skin drawing.

import { pointAt, sliderProgress, type Beatmap, type HitObject, type Vec } from '@/lib/beatmap'
import { clamp01, drawDigits, frameAt, rgbStr, shade, type Frame } from './common'
import type { RGB } from './config'
import { countUntil, healthAt, noise, playOf, type Play, type Result } from './results'
import { drawTex } from './textures'

export function preemptOf(ar: number) {
  return ar < 5 ? 1200 + (600 * (5 - ar)) / 5 : 1200 - (750 * (ar - 5)) / 5
}

export interface Geo {
  s: number
  ox: number
  oy: number
  r: number
  /** 1x texture px → screen px for circle sprites */
  ck: number
  /** 1x texture px → screen px for screen-space sprites (spinner, cursor, HUD) */
  k: number
}

export function geometry(W: number, H: number, cs: number): Geo {
  const s = Math.min(W / 640, H / 480)
  const ox = (W - 512 * s) / 2
  const oy = (H - 384 * s) / 2 + 8 * s
  const r = 54.4 - 4.48 * cs
  return { s, ox, oy, r, ck: (r / 64) * s, k: (H / 768) }
}

export const toScreen = (g: Geo, x: number, y: number): Vec => [g.ox + x * g.s, g.oy + y * g.s]

export interface StdState {
  trail: { x: number; y: number; t: number }[]
}

export function newStdState(): StdState {
  return { trail: [] }
}

function comboColour(f: Frame, _bm: Beatmap, o: HitObject): RGB {
  const list = f.cfg.combo
  return list[o.comboIndex % list.length]
}

export function cursorPos(bm: Beatmap, t: number): Vec {
  const objs = bm.objects
  if (!objs.length) return [256, 192]
  let i = objs.findIndex((o) => o.time > t)
  if (i === -1) i = objs.length
  const prev = objs[i - 1]
  const next = objs[i]
  if (prev && t <= prev.endTime) {
    if (prev.kind === 'slider') return pointAt(prev.slider!, sliderProgress(prev, t))
    if (prev.kind === 'spinner') {
      const a = (t - prev.time) / 60
      const rr = 60 * Math.min(1, (t - prev.time) / 300)
      return [256 + Math.cos(a) * rr, 192 + Math.sin(a) * rr]
    }
    return [prev.x, prev.y]
  }
  const end = (o: HitObject): Vec =>
    o.kind === 'slider' ? pointAt(o.slider!, o.slider!.repeats % 2 === 1 ? 1 : 0) : o.kind === 'spinner' ? [256, 192] : [o.x, o.y]
  if (!prev) return next ? [next.x, next.y] : [256, 192]
  if (!next) return end(prev)
  const a = end(prev)
  const u = clamp01((t - prev.endTime) / Math.max(1, next.time - prev.endTime))
  const e = u * u * (3 - 2 * u)
  return [a[0] + (next.x - a[0]) * e, a[1] + (next.y - a[1]) * e]
}

function drawCircle(f: Frame, g: Geo, bm: Beatmap, o: HitObject, x: number, y: number, alpha: number, scale: number, start: boolean, number: boolean) {
  const { ctx, tex, cfg } = f
  const col = comboColour(f, bm, o)
  const base = start ? tex.first('sliderstartcircle', 'hitcircle') : tex.get('hitcircle')
  const over = start && tex.exists('sliderstartcircle') ? tex.get('sliderstartcircleoverlay') : tex.get('hitcircleoverlay')
  const [sx, sy] = toScreen(g, x, y)
  if (base) drawTex(ctx, base, tex.tinted(base, col), sx, sy, g.ck * scale, { alpha })
  else {
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.fillStyle = rgbStr(col)
    ctx.strokeStyle = 'white'
    ctx.lineWidth = g.r * g.s * 0.12
    ctx.beginPath()
    ctx.arc(sx, sy, g.r * g.s * 0.92 * scale, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.restore()
  }
  const drawNum = () => {
    if (number && scale <= 1.001)
      drawDigits(f, String(o.comboNumber), cfg.hitCirclePrefix, cfg.hitCircleOverlap, sx, sy, g.ck * 0.8, 'center', alpha)
  }
  if (!cfg.overlayAboveNumber) {
    if (over) drawTex(ctx, over, over.img, sx, sy, g.ck * scale, { alpha })
    drawNum()
  } else {
    drawNum()
    if (over) drawTex(ctx, over, over.img, sx, sy, g.ck * scale, { alpha })
  }
}

function drawSliderBody(f: Frame, g: Geo, bm: Beatmap, o: HitObject, alpha: number) {
  const { layer, W, H, cfg } = f
  const s = o.slider!
  layer.clearRect(0, 0, W, H)
  layer.lineCap = 'round'
  layer.lineJoin = 'round'
  const path = new Path2D()
  s.points.forEach((p, i) => {
    const [x, y] = toScreen(g, p[0], p[1])
    if (i) path.lineTo(x, y)
    else path.moveTo(x, y)
  })
  const rad = g.r * g.s
  const track = cfg.sliderTrack ?? shade(comboColour(f, bm, o), 0.85)
  layer.strokeStyle = rgbStr(cfg.sliderBorder)
  layer.lineWidth = rad * 2 * 0.96
  layer.stroke(path)
  // Legacy-style radial gradient: darker outer edge → lighter centre.
  const steps = 6
  for (let i = 0; i < steps; i++) {
    const u = i / (steps - 1)
    layer.strokeStyle = rgbStr(shade(track, 0.72 + 0.4 * u))
    layer.lineWidth = rad * 2 * 0.82 * (1 - u * 0.75)
    layer.stroke(path)
  }
  const ctx = f.ctx
  ctx.save()
  ctx.globalAlpha = alpha * 0.85
  ctx.drawImage(layer.canvas, 0, 0)
  ctx.restore()
}

function dirAt(o: HitObject, progress: number): number {
  const s = o.slider!
  const a = pointAt(s, Math.max(0, progress - 0.01))
  const b = pointAt(s, Math.min(1, progress + 0.01))
  return Math.atan2(b[1] - a[1], b[0] - a[0])
}

function drawSlider(f: Frame, g: Geo, bm: Beatmap, o: HitObject, preempt: number, fadeIn: number, droppedAt = Infinity) {
  const { ctx, tex, t, cfg } = f
  const s = o.slider!
  const appear = clamp01((t - (o.time - preempt)) / fadeIn)
  const out = t > o.endTime ? 1 - clamp01((t - o.endTime) / 240) : 1
  const alpha = appear * out
  if (alpha <= 0) return
  drawSliderBody(f, g, bm, o, alpha)

  // ticks
  const tick = tex.get('sliderscorepoint')
  const tickDist = bm.sliderMultiplier * 100
  if (s.length > tickDist * 1.2) {
    for (let d = tickDist; d < s.length - 20; d += tickDist) {
      const pr = d / s.length
      if (t > o.time && t > o.time + pr * s.spanDuration && s.repeats === 1) continue
      const [x, y] = toScreen(g, ...pointAt(s, pr))
      if (tick) drawTex(ctx, tick, tick.img, x, y, g.ck, { alpha })
      else {
        ctx.fillStyle = `rgba(255,255,255,${alpha})`
        ctx.beginPath()
        ctx.arc(x, y, g.r * g.s * 0.12, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }

  // end circle + reverse arrows
  const endP = pointAt(s, 1)
  const [ex, ey] = toScreen(g, endP[0], endP[1])
  const endTex = tex.get('sliderendcircle')
  if (endTex) drawTex(ctx, endTex, tex.tinted(endTex, comboColour(f, bm, o)), ex, ey, g.ck, { alpha })
  const endOver = tex.get('sliderendcircleoverlay')
  if (endOver) drawTex(ctx, endOver, endOver.img, ex, ey, g.ck, { alpha })
  const spanNow = Math.floor((t - o.time) / s.spanDuration)
  if (s.repeats > 1) {
    const arrow = tex.get('reversearrow')
    const beat = 1 + 0.15 * (1 - (((t % 300) + 300) % 300) / 300)
    const showEnd = spanNow < s.repeats - 1 && (spanNow < 0 || spanNow % 2 === 0 || spanNow < s.repeats - 2)
    const showStart = s.repeats > 2 && spanNow < s.repeats - 1 && spanNow >= 0
    const draw = (x: number, y: number, rot: number) => {
      if (arrow) drawTex(ctx, arrow, arrow.img, x, y, g.ck * beat, { alpha, rot })
      else {
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(rot)
        ctx.fillStyle = `rgba(255,255,255,${alpha})`
        ctx.beginPath()
        const r = g.r * g.s * 0.5
        ctx.moveTo(r, 0)
        ctx.lineTo(-r * 0.5, -r * 0.7)
        ctx.lineTo(-r * 0.5, r * 0.7)
        ctx.fill()
        ctx.restore()
      }
    }
    if (showEnd) draw(ex, ey, dirAt(o, 1) + Math.PI)
    if (showStart) {
      const [sx, sy] = toScreen(g, s.points[0][0], s.points[0][1])
      draw(sx, sy, dirAt(o, 0))
    }
  }

  // head circle until it is hit
  if (t < o.time) {
    drawCircle(f, g, bm, o, o.x, o.y, appear, 1, true, true)
  } else if (t < o.time + 240) {
    const u = (t - o.time) / 240
    drawCircle(f, g, bm, o, o.x, o.y, 1 - u, 1 + 0.4 * u, true, false)
  }

  // ball + follow circle
  if (t >= o.time && t <= o.endTime) {
    const pr = sliderProgress(o, t)
    const [bx, by] = toScreen(g, ...pointAt(s, pr))
    const span = Math.floor((t - o.time) / s.spanDuration)
    const rot = dirAt(o, pr) + (span % 2 === 1 ? Math.PI : 0)
    const frames = tex.frames('sliderb', '')
    const fps = Math.max(1, (s.length / s.spanDuration) * 1000 / 12)
    const ball = frameAt(frames, t - o.time, fps)
    if (ball) {
      const tint = cfg.allowSliderBallTint ? comboColour(f, bm, o) : (cfg.sliderBall ?? [255, 255, 255])
      const nd = tex.get('sliderb-nd')
      if (nd) drawTex(ctx, nd, tex.tinted(nd, [5, 5, 5]), bx, by, g.ck, { rot })
      drawTex(ctx, ball, tex.tinted(ball, tint as RGB), bx, by, g.ck, { rot })
      const spec = tex.get('sliderb-spec')
      if (spec) {
        ctx.save()
        ctx.globalCompositeOperation = 'lighter'
        drawTex(ctx, spec, spec.img, bx, by, g.ck)
        ctx.restore()
      }
    } else {
      ctx.fillStyle = rgbStr(comboColour(f, bm, o))
      ctx.beginPath()
      ctx.arc(bx, by, g.r * g.s * 0.8, 0, Math.PI * 2)
      ctx.fill()
    }
    const follow = frameAt(tex.frames('sliderfollowcircle'), t - o.time, 30)
    const grow = Math.min(1, (t - o.time) / 180)
    if (follow && t < droppedAt) drawTex(ctx, follow, follow.img, bx, by, g.ck * (0.5 + 0.5 * grow), { alpha: grow })
  }
  // approach circle
  if (t < o.time) drawApproach(f, g, bm, o, preempt, appear)
}

function drawApproach(f: Frame, g: Geo, bm: Beatmap, o: HitObject, preempt: number, appear: number) {
  const { ctx, tex, t } = f
  const u = clamp01((o.time - t) / preempt)
  const sc = 1 + 3 * u
  const [x, y] = toScreen(g, o.x, o.y)
  const a = tex.get('approachcircle')
  const col = comboColour(f, bm, o)
  if (a) drawTex(ctx, a, tex.tinted(a, col), x, y, g.ck * sc, { alpha: appear * 0.9 })
  else {
    ctx.save()
    ctx.globalAlpha = appear * 0.9
    ctx.strokeStyle = rgbStr(col)
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(x, y, g.r * g.s * sc, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }
}

function drawSpinner(f: Frame, g: Geo, o: HitObject) {
  const { ctx, tex, t, W, H } = f
  const fadeIn = clamp01((t - (o.time - 400)) / 400)
  const out = t > o.endTime ? 1 - clamp01((t - o.endTime) / 240) : 1
  const alpha = fadeIn * out
  if (alpha <= 0) return
  const prog = clamp01((t - o.time) / Math.max(1, o.endTime - o.time))
  const spin = Math.max(0, t - o.time) / 1000
  const rot = spin * spin * 3 + spin * 6
  const [cx, cy] = toScreen(g, 256, 192)
  const k = g.k
  // LegacyNewStyleSpinner grows from 80% to full size with progress
  const nk = k * (0.8 + 0.2 * prog * (2 - prog))
  if (tex.exists('spinner-top') || tex.exists('spinner-bottom')) {
    // "new" style (skin version 2+)
    const glow = tex.get('spinner-glow')
    if (glow) {
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      drawTex(ctx, glow, tex.tinted(glow, [3, 151, 255]), cx, cy, nk, { alpha: alpha * prog })
      ctx.restore()
    }
    const bottom = tex.get('spinner-bottom')
    const topRot = tex.exists('spinner-middle2') ? rot * 0.5 : rot
    if (bottom) drawTex(ctx, bottom, bottom.img, cx, cy, nk, { alpha, rot: topRot / 3 })
    const top = tex.get('spinner-top')
    if (top) drawTex(ctx, top, top.img, cx, cy, nk, { alpha, rot: topRot })
    const m2 = tex.get('spinner-middle2')
    if (m2) drawTex(ctx, m2, m2.img, cx, cy, nk, { alpha, rot })
    const m = tex.get('spinner-middle')
    if (m) drawTex(ctx, m, tex.tinted(m, [255, Math.round(255 * (1 - prog)), Math.round(255 * (1 - prog))]), cx, cy, nk, { alpha })
  } else if (tex.exists('spinner-background') || tex.exists('spinner-circle')) {
    const bg = tex.get('spinner-background')
    if (bg) drawTex(ctx, bg, bg.img, W / 2, H / 2 + 29 * k, k, { alpha })
    const metre = tex.get('spinner-metre')
    if (metre) {
      const w = metre.w * k,
        h = metre.h * k
      const x0 = W / 2 - w / 2,
        y0 = H / 2 + 29 * k - h / 2
      const fill = Math.floor(prog * 10) / 10
      ctx.save()
      ctx.globalAlpha = alpha
      ctx.beginPath()
      ctx.rect(x0, y0 + h * (1 - fill), w, h * fill)
      ctx.clip()
      ctx.drawImage(metre.img, x0, y0, w, h)
      ctx.restore()
    }
    const circle = tex.get('spinner-circle')
    if (circle) drawTex(ctx, circle, circle.img, cx, cy, k, { alpha, rot })
    const appr = tex.get('spinner-approachcircle')
    if (appr) drawTex(ctx, appr, appr.img, cx, cy, k * (1 - prog) * 1.86, { alpha })
  } else {
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'
    ctx.lineWidth = 6
    ctx.beginPath()
    ctx.arc(cx, cy, 180 * g.s * (1 - prog * 0.9), 0, Math.PI * 2)
    ctx.stroke()
    ctx.translate(cx, cy)
    ctx.rotate(rot)
    ctx.strokeRect(-40 * g.s, -40 * g.s, 80 * g.s, 80 * g.s)
    ctx.restore()
  }
  const clear = tex.get('spinner-clear')
  if (clear && prog >= 1 && t <= o.endTime + 240) drawTex(ctx, clear, clear.img, cx, cy - 115 * k, k, { alpha })
  const rpm = tex.get('spinner-rpm')
  if (rpm && t >= o.time && t <= o.endTime) drawTex(ctx, rpm, rpm.img, W / 2, H - 2, k, { oy: 1, alpha })
}

function drawFollowPoints(f: Frame, g: Geo, bm: Beatmap, preempt: number) {
  const { ctx, tex, t } = f
  const fp = frameAt(tex.frames('followpoint'), t, 10)
  for (let i = 1; i < bm.objects.length; i++) {
    const a = bm.objects[i - 1],
      b = bm.objects[i]
    if (b.newCombo || a.kind === 'spinner' || b.kind === 'spinner') continue
    if (t < b.time - preempt || t > b.time) continue
    const ap = a.kind === 'slider' ? pointAt(a.slider!, a.slider!.repeats % 2 === 1 ? 1 : 0) : ([a.x, a.y] as Vec)
    const dx = b.x - ap[0],
      dy = b.y - ap[1]
    const d = Math.hypot(dx, dy)
    if (d < g.r * 3) continue
    const ang = Math.atan2(dy, dx)
    for (let p = g.r * 1.5; p < d - g.r * 1.2; p += 32) {
      const u = p / d
      const appearAt = a.endTime - preempt + u * (b.time - a.endTime)
      const vanishAt = a.endTime + u * (b.time - a.endTime)
      if (t < appearAt || t > vanishAt + 200) continue
      const alpha = clamp01((t - appearAt) / 200) * (t > vanishAt ? 1 - (t - vanishAt) / 200 : 1)
      const [x, y] = toScreen(g, ap[0] + dx * u, ap[1] + dy * u)
      if (fp) drawTex(ctx, fp, fp.img, x, y, g.ck, { rot: ang, alpha })
      else {
        ctx.fillStyle = `rgba(255,255,255,${alpha * 0.6})`
        ctx.fillRect(x - 4, y - 1, 8, 2)
      }
    }
  }
}

const RESULT_IMAGE: Record<Result, string> = { great: 'hit300', ok: 'hit100', meh: 'hit50', miss: 'hit0' }

/** Scale of a still judgement image over time (LegacyJudgementPieceOld). */
function judgementScale(age: number): number {
  if (age < 96) return 0.6 + (0.5 * age) / 96
  if (age < 120) return 1.1
  if (age < 144) return 1.1 - (0.2 * (age - 120)) / 24
  return Math.min(1, 0.95 + (0.05 * (age - 144)) / 24)
}

function drawJudgements(f: Frame, g: Geo, play: Play) {
  const { ctx, tex, t } = f
  const alphaAt = (age: number) => clamp01(age / 120) * (1 - clamp01((age - 500) / 600))
  play.judged.forEach(({ time, o, result }, i) => {
    const age = t - time
    if (age < 0 || age > 1100) return
    const frames = tex.frames(RESULT_IMAGE[result])
    const j = frameAt(frames, age, 60, false)
    if (!j) return
    const [x, y] = o.kind === 'spinner' ? toScreen(g, 256, 192) : toScreen(g, o.x, o.y)
    const alpha = alphaAt(age)
    // animated judgements play as they are, still ones get lazer's motion
    if (frames.length > 1) drawTex(ctx, j, j.img, x, y, g.ck, { alpha })
    else if (result === 'miss') {
      const fall = (age / 1100) ** 2
      const tilt = ((noise(i) - 0.5) * 17.2 * Math.PI) / 180
      const rot = age < 120 ? (tilt * age) / 120 : tilt * (1 + ((age - 120) / 980) ** 2)
      drawTex(ctx, j, j.img, x, y + (80 * fall - 5) * g.ck, g.ck * (1.6 - 0.6 * clamp01(age / 100) ** 2), { alpha, rot })
    } else drawTex(ctx, j, j.img, x, y, g.ck * judgementScale(age), { alpha })
  })
  // lazer shows this one only if the skin has it
  for (const o of play.dropped.keys()) {
    const age = t - o.endTime
    if (age < 0 || age > 850) continue
    const j = frameAt(tex.frames('sliderendmiss'), age, 60, false)
    if (!j) continue
    const [x, y] = toScreen(g, ...pointAt(o.slider!, o.slider!.repeats % 2))
    drawTex(ctx, j, j.img, x, y, g.ck * (1.2 - 0.2 * clamp01(age / 100) ** 2), { alpha: clamp01(age / 120) * (1 - clamp01((age - 250) / 600)) })
  }
}

function drawCursor(f: Frame, g: Geo, bm: Beatmap, st: StdState) {
  const { ctx, tex, t, cfg } = f
  const [cx, cy] = toScreen(g, ...cursorPos(bm, t))
  st.trail = st.trail.filter((p) => t - p.t < 180 && p.t <= t)
  const last = st.trail[st.trail.length - 1]
  if (!last || Math.hypot(last.x - cx, last.y - cy) > 3) st.trail.push({ x: cx, y: cy, t })
  const trail = tex.get('cursortrail')
  if (trail)
    for (const p of st.trail) drawTex(ctx, trail, trail.img, p.x, p.y, g.k, { alpha: 1 - (t - p.t) / 180 })
  const cur = tex.get('cursor')
  const rot = cfg.cursorRotate ? (t / 1000) * Math.PI * 0.5 : 0
  if (cur) drawTex(ctx, cur, cur.img, cx, cy, g.k, { rot, ox: cfg.cursorCentre ? 0.5 : 0, oy: cfg.cursorCentre ? 0.5 : 0 })
  else {
    ctx.fillStyle = '#ffd34d'
    ctx.beginPath()
    ctx.arc(cx, cy, 10 * g.k * 1.6, 0, Math.PI * 2)
    ctx.fill()
  }
  const mid = tex.get('cursormiddle')
  if (mid) drawTex(ctx, mid, mid.img, cx, cy, g.k)
}

export function drawHud(f: Frame, score: number, combo: number, health = 1) {
  const { ctx, tex, cfg, W, H } = f
  const k = H / 768
  const bg = tex.get('scorebar-bg')
  if (bg) drawTex(ctx, bg, bg.img, 0, 0, k, { ox: 0, oy: 0 })
  const colFrames = tex.frames('scorebar-colour')
  const col = frameAt(colFrames, f.t, 10)
  if (col) {
    const x = bg ? 5 * k : 0,
      y = bg ? 16 * k : 0
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, col.w * k * health, col.h * k)
    ctx.clip()
    drawTex(ctx, col, col.img, x, y, k, { ox: 0, oy: 0 })
    ctx.restore()
  }
  drawDigits(f, String(Math.floor(score)).padStart(8, '0'), cfg.scorePrefix, cfg.scoreOverlap, W - 6 * k, 30 * k, k * 0.96, 'right')
  if (combo > 0) drawDigits(f, `${combo}x`, cfg.comboPrefix, cfg.comboOverlap, 8 * k, H - 32 * k, k * 1.28, 'left')
}

export function renderStd(f: Frame, bm: Beatmap, st: StdState, mixed: boolean) {
  const { ctx, t } = f
  const g = geometry(f.W, f.H, bm.cs)
  const preempt = preemptOf(bm.ar)
  const fadeIn = Math.min(400, preempt * 0.66)
  const play = playOf(bm, mixed)

  drawFollowPoints(f, g, bm, preempt)

  const visible = bm.objects.filter((o) => t >= o.time - preempt && t <= o.endTime + 400)
  for (let i = visible.length - 1; i >= 0; i--) {
    const o = visible[i]
    if (o.kind === 'spinner') drawSpinner(f, g, o)
  }
  for (let i = visible.length - 1; i >= 0; i--) {
    const o = visible[i]
    if (o.kind === 'slider') drawSlider(f, g, bm, o, preempt, fadeIn, play.dropped.get(o))
    else if (o.kind === 'circle') {
      const { time, result } = play.of.get(o)!
      if (t < time) {
        const a = clamp01((t - (o.time - preempt)) / fadeIn)
        drawCircle(f, g, bm, o, o.x, o.y, a, 1, false, true)
        if (t < o.time) drawApproach(f, g, bm, o, preempt, a)
      } else if (result === 'miss') {
        if (t < time + 100) drawCircle(f, g, bm, o, o.x, o.y, 1 - (t - time) / 100, 1, false, true)
      } else if (t < time + 240) {
        const u = (t - time) / 240
        drawCircle(f, g, bm, o, o.x, o.y, 1 - u, 1 + 0.4 * u, false, false)
      }
    }
  }
  drawJudgements(f, g, play)

  const combo = play.combo[countUntil(play.combo, t) - 1]?.value ?? 0
  const points = play.totals[countUntil(play.judged, t) - 1]?.points ?? 0
  // sways a little so the bar's fill can be seen moving
  drawHud(f, points, combo, healthAt(play, t) * (0.6 + 0.4 * Math.abs(Math.sin(t / 4000))))
  drawCursor(f, g, bm, st)
  void ctx
}
