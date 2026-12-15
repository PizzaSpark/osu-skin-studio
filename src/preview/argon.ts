// osu!standard autoplay drawn the way lazer's argon skin draws it. Argon is code, not images, so this
// follows osu.Game.Rulesets.Osu/Skinning/Argon and the argon HUD in osu.Game/Screens/Play/HUD:
// sizes, colours, durations and easings are lazer's. Object sizes are in lazer units (a circle is 128).

import { pointAt, sliderProgress, type Beatmap, type HitObject, type Vec } from '@/lib/beatmap'
import { clamp01, rgbStr, type Frame } from './common'
import type { RGB } from './config'
import { countUntil, healthAt, hitWindows, noise, playOf, type Judgement, type Play, type Result } from './results'
import { cursorPos, geometry, preemptOf, toScreen, type Geo } from './std'
import { drawTex, type Tex } from './textures'

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

// ---------- lazer constants ----------

const D = 128
const BORDER = D * (2 / 58)
const GRADIENT = BORDER * 2.5
const OUTER_GRADIENT = D - BORDER * 4
const INNER_GRADIENT = OUTER_GRADIENT - GRADIENT * 2
const INNER_FILL = INNER_GRADIENT - GRADIENT * 2
const FOLLOW_AREA = 2.4

const PINK: RGB = [252, 97, 143]
const PINK_DARK: RGB = [187, 26, 65]
const BLUE: RGB = [102, 204, 255]
const BLUE0: RGB = [153, 221, 255]
const GREEN: RGB = [136, 179, 0]
const YELLOW: RGB = [255, 204, 34]
const RED: RGB = [237, 17, 33]
/** OsuColour.ForHitResult */
const RESULT_COLOUR: Record<Result, RGB> = { great: BLUE, ok: GREEN, meh: YELLOW, miss: RED }
const WHITE: RGB = [255, 255, 255]

const TAU = Math.PI * 2

// ---------- helpers ----------

const outQuad = (u: number) => u * (2 - u)
const outQuint = (u: number) => 1 - (1 - u) ** 5
const outElasticHalf = (u: number) => (u >= 1 ? 1 : 2 ** (-10 * u) * Math.sin(((0.5 * u - 0.075) * TAU) / 0.3) + 1)
const lerp = (a: number, b: number, u: number) => a + (b - a) * u
/** osu!framework's Darken: every channel divided by (1 + amount). */
const darken = (c: RGB, a: number): RGB => [c[0] / (1 + a), c[1] / (1 + a), c[2] / (1 + a)]
const mix = (a: RGB, b: RGB, u: number): RGB => [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)]

function vgrad(c: Ctx, size: number, top: string, bottom: string) {
  const g = c.createLinearGradient(0, -size / 2, 0, size / 2)
  g.addColorStop(0, top)
  g.addColorStop(1, bottom)
  return g
}
function disc(c: Ctx, d: number, fill: string | CanvasGradient) {
  c.beginPath()
  c.arc(0, 0, Math.max(0, d / 2), 0, TAU)
  c.fillStyle = fill
  c.fill()
}
/** A ring whose border sits inside its diameter, like lazer's RingPiece. */
function ring(c: Ctx, d: number, width: number, stroke: string | CanvasGradient) {
  c.beginPath()
  c.arc(0, 0, Math.max(0, d / 2 - width / 2), 0, TAU)
  c.lineWidth = width
  c.strokeStyle = stroke
  c.stroke()
}
/** CircularProgress: `fill` of a full turn centred on `mid` (radians), border inside the diameter. */
function arc(c: Ctx, d: number, width: number, mid: number, fill: number, stroke: string) {
  c.beginPath()
  c.arc(0, 0, d / 2 - width / 2, mid - fill * Math.PI, mid + fill * Math.PI)
  c.lineWidth = width
  c.lineCap = 'round'
  c.strokeStyle = stroke
  c.stroke()
}
function chevron(c: Ctx, x: number, w: number, h: number, width: number, stroke: string | CanvasGradient) {
  c.beginPath()
  c.moveTo(x - w / 2, -h / 2)
  c.lineTo(x + w / 2, 0)
  c.lineTo(x - w / 2, h / 2)
  c.lineWidth = width
  c.lineCap = 'round'
  c.lineJoin = 'round'
  c.strokeStyle = stroke
  c.stroke()
}
/** Solid disc with a soft edge: lazer's non-hollow glow/shadow edge effects. */
function softDisc(c: Ctx, radius: number, blur: number, col: RGB) {
  const outer = radius + blur
  const g = c.createRadialGradient(0, 0, 0, 0, 0, outer)
  g.addColorStop(0, rgbStr(col))
  for (let i = 0; i <= 8; i++) g.addColorStop((radius + (blur * i) / 8) / outer, rgbStr(col, (1 - i / 8) ** 2))
  disc(c, outer * 2, g)
}
function text(c: Ctx, s: string, x: number, y: number, size: number, weight: number, fill: string, align: CanvasTextAlign = 'center', baseline: CanvasTextBaseline = 'middle') {
  c.font = `${weight} ${size}px Torus, "Outfit Variable", sans-serif`
  c.textAlign = align
  c.textBaseline = baseline
  c.fillStyle = fill
  c.fillText(s, x, y)
}
/** Run `draw` with the origin at a screen position and one unit = `k` pixels. */
function at(ctx: CanvasRenderingContext2D, x: number, y: number, k: number, alpha: number, draw: () => void, rot = 0) {
  if (alpha <= 0 || k <= 0) return
  ctx.save()
  ctx.globalAlpha *= Math.min(1, alpha)
  ctx.translate(x, y)
  if (rot) ctx.rotate(rot)
  ctx.scale(k, k)
  draw()
  ctx.restore()
}

// ---------- autoplay facts derived once per map ----------

interface SpinInfo {
  required: number
  maxBonus: number
  /** Turns per ms. */
  rate: number
}
const range = (v: number, lo: number, mid: number, hi: number) => (v > 5 ? mid + ((hi - mid) * (v - 5)) / 5 : mid - ((mid - lo) * (5 - v)) / 5)

function spinInfo(o: HitObject, od: number): SpinInfo {
  const dur = Math.max(1, o.endTime - o.time)
  const required = Math.floor((range(od, 90, 150, 225) / 60) * (dur / 1000))
  const possible = Math.floor((range(od, 250, 380, 430) / 60) * (dur / 1000))
  // lazer's auto spins at 477 RPM, which fills the progress arcs almost at once. Spin like a
  // person instead: the spinner clears 60% of the way through, so both states can be seen.
  return { required, maxBonus: Math.max(0, possible - required - 2), rate: Math.max(1, required) / (dur * 0.6) }
}

const spins = new WeakMap<HitObject, SpinInfo>()
function spinOf(o: HitObject, od: number): SpinInfo {
  let info = spins.get(o)
  if (!info) spins.set(o, (info = spinInfo(o, od)))
  return info
}

/** Map times at the two ends of argon's song progress bar. */
export function argonProgressRange(bm: Beatmap): [number, number] {
  const p = playOf(bm, false)
  return [p.first, p.last]
}

const accentOf = (f: Frame, o: HitObject): RGB => f.cfg.combo[o.comboIndex % f.cfg.combo.length]
const fadeInOf = (preempt: number) => 400 * Math.min(1, preempt / 450)

// ---------- circles (ArgonMainCirclePiece) ----------

function drawCirclePiece(f: Frame, x: number, y: number, u: number, col: RGB, number: number, withOuterFill: boolean, alpha: number, sinceHit: number) {
  const { ctx } = f
  const hit = sinceHit >= 0
  if (sinceHit >= 800) return
  // everything fades over 800ms (out quad) once hit
  at(ctx, x, y, u, hit ? alpha * (1 - sinceHit / 800) ** 2 : alpha, () => {
    const base = ctx.globalAlpha
    const dark = rgbStr(darken(col, 4))
    const fills = hit ? 1 - outQuint(clamp01(sinceHit / 150)) : 1
    const shrink = (from: number, to: number, delay = 0) => (hit ? lerp(from, to, outElasticHalf(clamp01((sinceHit - delay) / 400))) : from)

    if (withOuterFill && fills > 0.002) {
      ctx.globalAlpha = base * fills
      disc(ctx, D - 1, dark)
    }

    const bomb = sinceHit - 12.5
    const og = shrink(OUTER_GRADIENT, OUTER_GRADIENT * 0.8, 12.5)
    const white = hit ? clamp01(bomb / 80) : 0
    ctx.globalAlpha = base * (hit ? 1 - clamp01((bomb - 80) / 150) : 1)
    if (ctx.globalAlpha > 0) disc(ctx, og, vgrad(ctx, og, rgbStr(mix(col, WHITE, white)), rgbStr(mix(darken(col, 0.1), WHITE, white))))

    if (fills > 0.002) {
      ctx.globalAlpha = base * fills
      disc(ctx, INNER_GRADIENT, vgrad(ctx, INNER_GRADIENT, rgbStr(darken(col, 0.5)), rgbStr(darken(col, 0.6))))
      disc(ctx, INNER_FILL, dark)
    }

    const num = hit ? 1 - clamp01(sinceHit / 75) : 1
    if (num > 0) {
      ctx.globalAlpha = base * num
      text(ctx, String(number), 0, 0, 52, 700, '#fff')
    }

    if (hit) {
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = base * outQuint(clamp01(sinceHit / 150))
      softDisc(ctx, 32, 64 * 1.2, col)
      ctx.restore()
    }

    ctx.globalAlpha = base
    const bd = shrink(D, D * 0.8 + BORDER)
    const c = hit ? clamp01(sinceHit / 800) : 0
    const edge = mix(WHITE, col, c)
    ring(ctx, bd, BORDER, hit ? vgrad(ctx, bd, rgbStr(edge, 1 - 0.5 * c), rgbStr(edge, 1 - c)) : '#fff')
  })
}

function drawApproach(f: Frame, g: Geo, o: HitObject, preempt: number, j: Judgement) {
  const { ctx, tex, t } = f
  if (j.result !== 'miss' && j.error < 0 && t >= j.time) return
  if (t > o.time + 50 || t < o.time - preempt) return
  const u = clamp01((o.time - t) / preempt)
  const shown = 0.9 * clamp01((t - (o.time - preempt)) / Math.min(fadeInOf(preempt) * 2, preempt))
  const alpha = t > o.time ? 0.9 * (1 - (t - o.time) / 50) : shown
  const [x, y] = toScreen(g, o.x, o.y)
  const col = accentOf(f, o)
  const a = tex.get('approachcircle')
  if (a) drawTex(ctx, a, tex.tinted(a, col), x, y, g.ck * (1 + 3 * u), { alpha })
  else at(ctx, x, y, g.ck * (1 + 3 * u), alpha, () => ring(ctx, D, 5, rgbStr(col)))
}

// ---------- sliders ----------

/** Screen path of a slider between two path fractions. */
function slicePath(g: Geo, o: HitObject, p0: number, p1: number): Path2D {
  const s = o.slider!
  const path = new Path2D()
  path.moveTo(...toScreen(g, ...pointAt(s, p0)))
  s.points.forEach((p, i) => {
    const u = s.cum[i] / s.length
    if (u > p0 && u < p1) path.lineTo(...toScreen(g, p[0], p[1]))
  })
  path.lineTo(...toScreen(g, ...pointAt(s, p1)))
  return path
}

/** Direction of travel along the path (radians) at a path fraction. */
function headingAt(o: HitObject, at: number): number {
  const a = pointAt(o.slider!, Math.max(0, at - 0.01))
  const b = pointAt(o.slider!, Math.min(1, at + 0.01))
  return Math.atan2(b[1] - a[1], b[0] - a[0])
}

function drawSlider(f: Frame, g: Geo, bm: Beatmap, o: HitObject, preempt: number, droppedAt: number | undefined) {
  const { ctx, layer, t, W, H } = f
  const s = o.slider!
  const u = g.ck
  const col = accentOf(f, o)
  const alpha = clamp01((t - (o.time - preempt)) / fadeInOf(preempt)) * (1 - clamp01((t - o.endTime) / 240))
  if (alpha <= 0) return
  const span = Math.max(-1, Math.min(s.repeats - 1, Math.floor((t - o.time) / s.spanDuration)))
  const ball = sliderProgress(o, Math.max(o.time, Math.min(o.endTime, t)))

  // ArgonSliderBody: combo-coloured border around a dark body, snaking in and out
  let p0 = 0
  let p1 = clamp01((t - (o.time - preempt)) / (preempt / 3))
  if (span === s.repeats - 1) {
    if (span % 2 === 1) p1 = ball
    else p0 = ball
  }
  const bodyAlpha = alpha * (1 - clamp01((t - o.endTime) / 40))
  if (bodyAlpha > 0) {
    layer.clearRect(0, 0, W, H)
    layer.lineCap = 'round'
    layer.lineJoin = 'round'
    const path = slicePath(g, o, p0, p1)
    layer.strokeStyle = rgbStr(col)
    layer.lineWidth = OUTER_GRADIENT * u
    layer.stroke(path)
    layer.strokeStyle = rgbStr(darken(col, 4))
    layer.lineWidth = INNER_GRADIENT * u
    layer.stroke(path)
    ctx.save()
    ctx.globalAlpha = bodyAlpha * 0.98
    ctx.drawImage(layer.canvas, 0, 0)
    ctx.restore()
  }

  // ArgonSliderScorePoint
  const tickDist = bm.sliderMultiplier * 100
  const reversed = span > 0 && span % 2 === 1
  for (let d = tickDist; d < s.length - 10; d += tickDist) {
    const pr = d / s.length
    if (pr > p1 && span < 0) continue
    const passAt = o.time + Math.max(0, span) * s.spanDuration + (reversed ? 1 - pr : pr) * s.spanDuration
    const gone = clamp01((t - passAt) / 150)
    const [x, y] = toScreen(g, ...pointAt(s, pr))
    at(ctx, x, y, u * (1 + 0.5 * outQuad(gone)), alpha * (1 - gone), () => ring(ctx, 12, 3, rgbStr(col)))
  }

  // ArgonReverseArrow
  for (let i = s.repeats - 2; i >= 0; i--) {
    const hitAt = o.time + (i + 1) * s.spanDuration
    const appearAt = i === 0 ? o.time - preempt + preempt / 3 : hitAt - s.spanDuration * 2
    const anim = Math.min(300, s.spanDuration)
    if (t < appearAt || t > hitAt + anim) continue
    const end = i % 2 === 0 ? 1 : 0
    const [x, y] = toScreen(g, ...pointAt(s, end))
    const gone = clamp01((t - hitAt) / anim)
    const loop = (t - appearAt) % 300
    const pulse = gone ? 0 : loop < 35 ? outQuad(loop / 35) : 1 - outQuad(clamp01((loop - 35) / 250))
    at(
      ctx,
      x,
      y,
      u * (1 + 0.5 * outQuad(gone)),
      alpha * clamp01((t - appearAt) / 150) * (1 - gone),
      () => {
        ctx.save()
        ctx.scale(1 + 0.3 * pulse, 1 + 0.3 * pulse)
        ctx.beginPath()
        ctx.roundRect(-20, -10, 40, 20, 10)
        ctx.fillStyle = '#fff'
        ctx.fill()
        const dark = rgbStr(darken(col, 4))
        chevron(ctx, -3, 4, 8, 2.4, dark)
        chevron(ctx, 3, 4, 8, 2.4, dark)
        ctx.restore()
        // the edge piece that nudges towards the direction of travel
        ctx.translate(-12 * pulse, 0)
        arc(ctx, OUTER_GRADIENT, GRADIENT, 0, 0.16, '#fff')
      },
      headingAt(o, end) + (end ? Math.PI : 0),
    )
  }

  // head (no outer fill, the body is already dark)
  const [hx, hy] = toScreen(g, o.x, o.y)
  drawCirclePiece(f, hx, hy, u, col, o.comboNumber, false, alpha, t - o.time)

  if (t < o.time) return
  const [bx, by] = toScreen(g, ...pointAt(s, ball))

  // ArgonFollowCircle
  const ended = t - o.endTime
  const press = outQuint(clamp01((t - o.time) / 300))
  const letGo = droppedAt === undefined ? -1 : t - droppedAt
  const size = letGo >= 0 ? lerp(FOLLOW_AREA, FOLLOW_AREA * 1.2, outQuint(clamp01(letGo / 150))) : ended > 0 ? lerp(FOLLOW_AREA, 1, outQuint(clamp01(ended / 300))) : lerp(1, FOLLOW_AREA, press)
  at(ctx, bx, by, u * size, press * (letGo >= 0 ? 1 - outQuint(clamp01(letGo / 150)) : ended > 0 ? 1 - outQuint(clamp01(ended / 150)) : 1), () => {
    ctx.globalCompositeOperation = 'lighter'
    const base = ctx.globalAlpha
    const fill = vgrad(ctx, D, rgbStr(col), rgbStr(darken(col, 0.5)))
    ctx.globalAlpha = base * 0.3
    disc(ctx, D - 8, fill)
    ctx.globalAlpha = base
    ring(ctx, D, 4, fill)
  })

  // ArgonSliderBall: the gradient stays upright while the arrow turns
  const ballAlpha = outQuint(clamp01((t - o.time) / 200)) * (ended > 0 ? 1 - outQuint(clamp01(ended / 50)) : 1)
  at(ctx, bx, by, u, ballAlpha, () => {
    disc(ctx, OUTER_GRADIENT - 1, vgrad(ctx, OUTER_GRADIENT, rgbStr(col), rgbStr(darken(col, 0.5))))
    ring(ctx, OUTER_GRADIENT, GRADIENT, '#fff')
    const pop = outElasticHalf(clamp01((t - o.time) / 200))
    ctx.rotate(headingAt(o, ball) + (reversed ? Math.PI : 0))
    ctx.scale(pop, pop)
    chevron(ctx, 0, 9, 22, 5, '#fff')
  })
}

// ---------- spinner (ArgonSpinner, ArgonSpinnerDisc and its arcs) ----------

const SPIN_D = 384 // as tall as the playfield
const ticksCache = new Map<number, OffscreenCanvas>()

/** ArgonSpinnerTicks: 25 tilted outlines, each with a faint glow. Drawn once per size. */
function spinnerTicks(scale: number): OffscreenCanvas {
  const px = Math.max(1, Math.round(SPIN_D * scale))
  let cv = ticksCache.get(px)
  if (cv) return cv
  if (ticksCache.size > 8) ticksCache.clear()
  cv = new OffscreenCanvas(px, px)
  const c = cv.getContext('2d')!
  c.translate(px / 2, px / 2)
  c.scale(px / SPIN_D, px / SPIN_D)
  const radius = ((SPIN_D - 16) / 2) * 0.75
  for (let i = 0; i < 25; i++) {
    const a = (i / 25) * TAU
    c.save()
    c.translate(Math.sin(a) * radius, Math.cos(a) * radius)
    c.rotate(-a - (120 * Math.PI) / 180)
    c.beginPath()
    c.roundRect(-14, -1.5, 28, 3, 1.5)
    c.lineWidth = 2
    c.strokeStyle = '#fff'
    c.shadowColor = 'rgba(255,255,255,0.35)'
    c.shadowBlur = 24 * (px / SPIN_D)
    c.stroke()
    c.restore()
  }
  ticksCache.set(px, cv)
  return cv
}

function drawSpinner(f: Frame, g: Geo, bm: Beatmap, o: HitObject, preempt: number) {
  const { ctx, t } = f
  const info = spinOf(o, bm.od)
  const since = t - o.time
  const ended = t - o.endTime
  const fadeIn = fadeInOf(preempt)
  const alpha = clamp01((t - (o.time - preempt)) / fadeIn) * (1 - clamp01(ended / 240))
  if (alpha <= 0) return

  const turns = Math.max(0, Math.min(t, o.endTime) - o.time) * info.rate
  const progress = info.required ? clamp01(turns / info.required) : since >= 0 ? 1 : 0
  const doneAt = o.time + (info.required ? info.required / info.rate : 0)
  // 0 → 1 over roughly 150ms after clearing, like lazer's 40ms half-life damping
  const cleared = t >= doneAt ? 1 - 0.5 ** ((t - doneAt) / 40) : 0
  const tracking = since > 0 ? 1 - 0.985 ** since : 0

  // grows in two steps: a small preview, then full size when the spinner starts
  const step = (small: number, full: number) => {
    const a = outQuint(clamp01((t - (o.time - preempt / 2)) / (preempt / 4))) * small
    return since > 0 ? lerp(small, full, outQuint(clamp01(since / (preempt / 2)))) : a
  }
  const out = ended > 0 ? outQuad(clamp01(ended / 320)) : 0
  const discScale = step(0.2, 1) * (1 + 0.2 * out)
  const centreScale = step(0.3, 0.8)
  const [x, y] = toScreen(g, 256, 192)

  at(ctx, x, y, g.s * discScale, alpha, () => {
    const base = ctx.globalAlpha
    const inner = SPIN_D - 16

    // pink fill growing from the centre with progress
    const turnAge = cleared ? ((turns - info.required) % 1) / info.rate : 0
    const flash = cleared && turns - info.required >= 1 && turnAge < 310 ? 0.2 * (1 - outQuint(clamp01((turnAge - 60) / 250))) : 0
    ctx.globalAlpha = base * (0.2 + 0.2 * tracking + flash)
    const fill = 0.1 + 0.88 * progress
    softDisc(ctx, (inner / 2) * fill, 40 * fill, PINK)

    // ticks turn with the cursor
    ctx.globalAlpha = base
    ctx.save()
    const ambient = (25 * ((o.endTime - o.time) / 2000) * clamp01((t - (o.time - preempt / 2)) / (preempt + o.endTime - o.time)) * Math.PI) / 180
    ctx.rotate(turns * TAU + ambient + out * Math.PI)
    ctx.drawImage(spinnerTicks(g.s), -SPIN_D / 2, -SPIN_D / 2, SPIN_D, SPIN_D)
    ctx.restore()

    // ArgonSpinnerRingArc: closes into a thicker full ring once cleared
    const ringFill = lerp(0.31, 0.5, cleared)
    const ringWidth = (inner / 2) * 0.02 * lerp(1, 2.2, cleared)
    arc(ctx, inner, ringWidth, -Math.PI / 2, ringFill, '#fff')
    arc(ctx, inner, ringWidth, Math.PI / 2, ringFill, '#fff')

    // ArgonSpinnerProgressArc: the bars on both sides fill outwards from their middle
    const width = (SPIN_D / 2) * 0.12
    for (const mid of [0, Math.PI]) {
      if (progress < 1) arc(ctx, SPIN_D, width, mid, 0.15, 'rgba(255,255,255,0.25)')
      const shown = progress > 0 ? 1 - cleared : 0
      if (shown < 0.01) continue
      ctx.save()
      ctx.globalAlpha = base * shown
      ctx.shadowColor = 'rgba(171,255,255,0.9)'
      ctx.shadowBlur = 40 * g.s * discScale
      arc(ctx, SPIN_D, width, mid, 0.15 * progress * (1 - cleared), '#fff')
      ctx.restore()
    }
  })

  at(ctx, x, y, g.s * centreScale, alpha, () => {
    const size = lerp(80, 40, tracking)
    ring(ctx, size * 0.8, 10, '#fff')
    ring(ctx, size, 3, '#fff')
  })

  at(ctx, x, y, g.s, alpha * clamp01(since / fadeIn), () => {
    text(ctx, String(Math.trunc(info.rate * 60000)), 0, 74, 28, 600, '#fff')
    text(ctx, 'SPINS PER MINUTE', 0, 98, 16, 600, '#fff')
  })

  // bonus spins start two turns after clearing
  const bonus = Math.min(info.maxBonus, Math.floor(turns) - info.required - 2)
  if (bonus > 0) {
    const age = t - (o.time + (info.required + 2 + bonus) / info.rate)
    const max = bonus === info.maxBonus
    at(ctx, x, y - 100 * g.s, g.s * lerp(1.5, max ? 2.8 : 1, outQuint(clamp01(age / 1000))), alpha * (1 - clamp01(age / (max ? 500 : 1500))), () =>
      text(ctx, max ? 'MAX' : String(bonus * 1000), 0, 0, 28, 700, max ? rgbStr(mix(PINK, WHITE, clamp01(age / 400))) : '#fff'),
    )
  }
}

// ---------- follow points, judgements, cursor ----------

function drawFollowPoints(f: Frame, g: Geo, bm: Beatmap, preempt: number) {
  const { ctx, t } = f
  const lead = 800 * Math.min(1, preempt / 450)
  for (let i = 1; i < bm.objects.length; i++) {
    const a = bm.objects[i - 1]
    const b = bm.objects[i]
    if (b.newCombo || a.kind === 'spinner' || b.kind === 'spinner') continue
    if (t < a.endTime - lead || t > b.time + 400) continue
    const from: Vec = a.kind === 'slider' ? pointAt(a.slider!, a.slider!.repeats % 2) : [a.x, a.y]
    const dx = b.x - from[0]
    const dy = b.y - from[1]
    const dist = Math.floor(Math.hypot(dx, dy))
    for (let d = 48; d < dist - 32; d += 32) {
      const u = d / dist
      const outAt = a.endTime + u * (b.time - a.endTime)
      const inn = clamp01((t - (outAt - lead)) / 400)
      const alpha = inn * (1 - clamp01((t - outAt) / 400))
      if (alpha <= 0) continue
      const e = outQuad(inn)
      const pos = u - 0.1 * (1 - e)
      const [x, y] = toScreen(g, from[0] + dx * pos, from[1] + dy * pos)
      at(
        ctx,
        x,
        y,
        g.ck * lerp(1.5, 1, e),
        alpha,
        () => {
          ctx.globalCompositeOperation = 'lighter'
          const grad = (k: number) => vgrad(ctx, 8, rgbStr(PINK, k), rgbStr(PINK_DARK, k))
          chevron(ctx, -2, 3, 6, 1.6, grad(0.2))
          chevron(ctx, 2, 3, 6, 1.6, grad(1))
        },
        Math.atan2(dy, dx),
      )
    }
  }
}

const RESULT_TEXT: Record<Result, string> = { great: 'GREAT', ok: 'OK', meh: 'MEH', miss: 'MISS' }
/** Small rings, large rings and how far they fly, per result. */
const EXPLOSION: Record<Result, [number, number, number]> = { great: [4, 4, 52], ok: [4, 0, 52 * 0.6], meh: [3, 0, 52 * 0.3], miss: [0, 0, 0] }

/** ArgonJudgementPiece, plus ArgonJudgementPieceSliderTickMiss for dropped slider ends. */
function drawJudgements(f: Frame, g: Geo, play: Play, part: 'rings' | 'text', pro: boolean) {
  const { ctx, t } = f
  play.judged.forEach(({ time, o, result }, i) => {
    const age = t - time
    // argon pro shows nothing for a perfect hit
    if (age < 0 || age > 1000 || (pro && result === 'great')) return
    const [x, y] = o.kind === 'spinner' ? toScreen(g, 256, 192) : toScreen(g, o.x, o.y)
    const fade = 1 - clamp01(age / 800)
    const col = rgbStr(RESULT_COLOUR[result])
    if (part === 'text') {
      const draw = () => {
        ctx.globalCompositeOperation = 'lighter'
        ctx.letterSpacing = '5px'
        text(ctx, RESULT_TEXT[result], 2.5, 0, 20, 700, col)
      }
      if (result === 'miss') {
        // shrinks in, then falls and tips over
        const fall = clamp01(age / 800) ** 5
        at(ctx, x, y + 100 * fall * g.ck, g.ck * lerp(1.6, 1, clamp01(age / 100) ** 2), fade, draw, (40 * fall * Math.PI) / 180)
      } else at(ctx, x, y, g.ck * lerp(1, 1.2, outQuint(clamp01(age / 1800))), fade * outQuint(clamp01(age / 300)), draw)
      return
    }
    const [small, large, travel] = EXPLOSION[result]
    at(ctx, x, y, g.ck, fade * (1 - outQuint(clamp01(age / 1000))), () => {
      ctx.globalCompositeOperation = 'lighter'
      for (let n = 0; n < small + large; n++) {
        const dir = noise(i * 16 + n) * TAU
        const far = lerp(travel / 2, travel, noise(i * 16 + n + 8)) * lerp(0.3, 1, outQuint(clamp01(age / 600)))
        ctx.save()
        ctx.translate(Math.cos(dir) * far, Math.sin(dir) * far)
        ring(ctx, n < small ? 9 : 14, 4, col)
        ctx.restore()
      }
    })
  })
  if (part === 'rings') return
  for (const o of play.dropped.keys()) {
    const age = t - o.endTime
    if (age < 0 || age > 600) continue
    const [x, y] = toScreen(g, ...pointAt(o.slider!, o.slider!.repeats % 2))
    at(ctx, x, y, g.ck * lerp(1.4, 1, outQuad(clamp01(age / 150))), 1 - age / 600, () => {
      ctx.globalCompositeOperation = 'lighter'
      disc(ctx, 12, rgbStr(RED))
    })
  }
}

function argonCursorPos(bm: Beatmap, play: Play, t: number): Vec {
  for (const { o } of play.judged) {
    if (o.kind !== 'spinner' || t < o.time || t > o.endTime) continue
    const info = spinOf(o, bm.od)
    const a = (t - o.time) * info.rate * TAU
    const r = 50 * clamp01((t - o.time) / 200)
    return [256 + Math.cos(a) * r, 192 + Math.sin(a) * r]
  }
  return cursorPos(bm, t)
}

function drawCursor(f: Frame, g: Geo, bm: Beatmap, play: Play) {
  const { ctx, tex, t } = f
  const [x, y] = toScreen(g, ...argonCursorPos(bm, play, t))

  // ArgonCursorTrail: additive, fades to the 4th power over 300ms, only where the cursor moved
  const trail = tex.get('cursortrail')
  if (trail) {
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    let lx = x
    let ly = y
    for (let age = 2; age < 300; age += 2) {
      const [px, py] = toScreen(g, ...argonCursorPos(bm, play, t - age))
      if (Math.hypot(px - lx, py - ly) < trail.w * g.s * 0.3) continue
      drawTex(ctx, trail, trail.img, px, py, g.s * 0.8, { alpha: 0.8 * (1 - age / 300) ** 4 })
      lx = px
      ly = py
    }
    ctx.restore()
  }

  let expand = 0
  for (const p of play.presses) {
    if (t < p.from || t > p.to + 400) continue
    expand = Math.max(expand, t <= p.to ? outElasticHalf(clamp01((t - p.from) / 400)) : 1 - outQuad((t - p.to) / 400))
  }
  // ArgonCursor, OsuCursor.SIZE = 28
  at(ctx, x, y, g.s * (1 + 0.2 * expand), 1, () => {
    disc(ctx, 27, rgbStr(darken(PINK, 0.6), 0.4))
    ring(ctx, 28, 6, vgrad(ctx, 28, rgbStr(PINK), rgbStr(PINK_DARK)))
    ring(ctx, 28, 2, 'rgba(255,255,255,0.8)')
  })
  at(ctx, x, y, g.s, 1, () => {
    const glow = ctx.createRadialGradient(0, 0, 2.8, 0, 0, 12)
    glow.addColorStop(0, 'rgba(171,255,255,0.4)')
    glow.addColorStop(1, 'rgba(171,255,255,0)')
    disc(ctx, 24, glow)
    disc(ctx, 5.6, '#fff')
  })
}

// ---------- HUD (ArgonSkin's default layout, on a 768-unit tall screen) ----------

const CELL = 30
const PITCH = 28
const GLYPHS: Record<string, string> = { '.': 'dot', '%': 'percent', x: 'x' }
const wires = new WeakMap<ImageBitmap, OffscreenCanvas>()

/** The dim "all segments" shape behind each digit: argon's 8 plus its mirror image. */
function wireframe(eight: Tex): OffscreenCanvas {
  let cv = wires.get(eight.img)
  if (!cv) {
    cv = new OffscreenCanvas(eight.img.width, eight.img.height)
    const c = cv.getContext('2d')!
    c.drawImage(eight.img, 0, 0)
    c.translate(cv.width, 0)
    c.scale(-1, 1)
    c.drawImage(eight.img, 0, 0)
    wires.set(eight.img, cv)
  }
  return cv
}

const advance = (ch: string) => (ch === '.' ? 4.5 : PITCH)
const counterWidth = (s: string) => [...s].reduce((w, ch) => w + advance(ch), 0) + 2

/** ArgonCounterTextComponent's digits: right-aligned text over a wireframe, 30 units tall from `y`. */
function counter(f: Frame, value: string, template: string, right: number, y: number, tint: RGB = WHITE) {
  const { ctx, tex } = f
  const eight = tex.get('score-8')
  const run = (s: string, each: (ch: string, cx: number) => void) => {
    let x = right - counterWidth(s)
    for (const ch of s) {
      each(ch, x + (advance(ch) + 2) / 2)
      x += advance(ch)
    }
  }
  // the digit images are 48.5 wide for a 30-unit cell
  const k = CELL / 48.5
  if (eight)
    run(template, (ch, cx) => {
      if (ch === '#') drawTex(ctx, eight, wireframe(eight), cx, y + 15, k, { alpha: 0.25 })
    })
  run(value, (ch, cx) => {
    const g = tex.get(`score-${GLYPHS[ch] ?? ch}`)
    if (g) drawTex(ctx, g, tex.tinted(g, tint), cx, y + 15, k)
  })
}
const label = (f: Frame, s: string, x: number, y: number) => text(f.ctx, s, x + 2.5, y + 1, 12, 700, rgbStr(BLUE0), 'left', 'top')

function wedge(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save()
  ctx.transform(1, 0, -0.8, 1, x, y)
  const g = ctx.createLinearGradient(0, 0, 0, 72)
  g.addColorStop(0, rgbStr(BLUE, 0))
  g.addColorStop(1, rgbStr(BLUE, 0.25))
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.roundRect(0, 0, 380, 72, 10)
  ctx.fill()
  ctx.restore()
}

/** The health bar's path: along the top, down a slope, then along the bottom (300×50, radius 10). */
const HEALTH: Vec[] = (() => {
  const out: Vec[] = [[10, 10]]
  const bend = (a: Vec, c: Vec, b: Vec) => {
    for (let i = 0; i <= 6; i++) {
      const u = i / 6
      out.push([0, 1].map((k) => (1 - u) ** 2 * a[k] + 2 * u * (1 - u) * c[k] + u * u * b[k]) as Vec)
    }
  }
  const r = 10 / Math.hypot(30, 30)
  bend([210, 10], [220, 10], [220 + 30 * r, 10 + 30 * r])
  bend([250 - 30 * r, 40 - 30 * r], [250, 40], [260, 40])
  out.push([290, 40])
  return out
})()

function healthPath(upTo: number): { path: Path2D; tip: Vec } {
  const total = HEALTH.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - HEALTH[i - 1][0], p[1] - HEALTH[i - 1][1]) : 0), 0)
  let left = total * upTo
  const path = new Path2D()
  path.moveTo(...HEALTH[0])
  let tip = HEALTH[0]
  for (let i = 1; i < HEALTH.length && left > 0; i++) {
    const a = HEALTH[i - 1]
    const b = HEALTH[i]
    const d = Math.hypot(b[0] - a[0], b[1] - a[1])
    const u = d ? Math.min(1, left / d) : 1
    tip = [lerp(a[0], b[0], u), lerp(a[1], b[1], u)]
    path.lineTo(...tip)
    left -= d
  }
  return { path, tip }
}

let healthBack: { k: number; cv: OffscreenCanvas } | null = null

/** ArgonHealthDisplayBackground: a glassy tube with a white rim, dark in the middle. */
function healthBackground(k: number): OffscreenCanvas {
  if (healthBack?.k === k) return healthBack.cv
  const cv = new OffscreenCanvas(Math.max(1, Math.ceil(300 * k)), Math.max(1, Math.ceil(50 * k)))
  const c = cv.getContext('2d')!
  c.scale(k, k)
  c.lineCap = 'round'
  c.lineJoin = 'round'
  const { path } = healthPath(1)
  const layer = (radius: number, style: string) => {
    c.lineWidth = radius * 2
    c.globalCompositeOperation = 'destination-out'
    c.strokeStyle = '#000'
    c.stroke(path)
    c.globalCompositeOperation = 'source-over'
    c.strokeStyle = style
    c.stroke(path)
  }
  layer(9.5, '#fff')
  for (let r = 8.5; r > 0; r -= 1) {
    const u = r / 15
    layer(r, `rgba(${[0, 0, 0].map(() => Math.round(255 * u)).join(',')},${0.2 + 0.6 * u})`)
  }
  healthBack = { k, cv }
  return cv
}

function drawHealth(f: Frame, play: Play, judged: number, k: number) {
  const { ctx, t } = f
  const health = healthAt(play, t)
  ctx.save()
  ctx.translate(50, 20)
  ctx.drawImage(healthBackground(k), 0, 0, 300, 50)
  ctx.globalCompositeOperation = 'lighter'
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  // health lost to a miss glows red for half a second, then drains away
  let m = judged - 1
  while (m >= 0 && play.judged[m].result !== 'miss' && t - play.judged[m].time < 900) m--
  const sinceMiss = m >= 0 && play.judged[m].result === 'miss' ? t - play.judged[m].time : Infinity
  if (sinceMiss < 800) {
    const lost = lerp(play.totals[m - 1]?.health ?? 1, health, outQuint(clamp01((sinceMiss - 500) / 300)))
    if (lost > health) {
      ctx.save()
      ctx.shadowColor = 'rgb(253,0,0)'
      ctx.shadowBlur = 24 * k
      ctx.strokeStyle = sinceMiss < 100 ? 'rgb(255,147,147)' : 'rgb(255,93,93)'
      ctx.lineWidth = 8
      ctx.stroke(healthPath(lost).path)
      ctx.restore()
    }
  }
  const { path, tip } = healthPath(health)
  ctx.strokeStyle = 'rgba(126,215,253,0.16)'
  for (const r of [7, 6, 5]) {
    ctx.lineWidth = r * 2
    ctx.stroke(path)
  }
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = 8
  ctx.stroke(path)
  // the glow at the end of the bar
  ctx.translate(...tip)
  const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 40)
  for (let i = 0; i <= 8; i++) g.addColorStop(i / 8, `rgba(126,215,253,${0.5 * (1 - i / 8) ** 8})`)
  disc(ctx, 80, g)
  ctx.restore()
}

/** BarHitErrorMeter on the left edge (mirrored by the caller for the right one). */
function drawHitError(f: Frame, play: Play, od: number) {
  const { ctx, t } = f
  const { great, ok, meh } = hitWindows(od)
  ctx.save()
  ctx.translate(2 + 8 + 7, 384)
  const bar = (window: number, col: RGB, fade: boolean) => {
    const h = (100 * window) / meh
    if (fade) {
      const g = ctx.createLinearGradient(0, -h, 0, h)
      g.addColorStop(0, rgbStr(col, 0))
      g.addColorStop(0.1, rgbStr(col))
      g.addColorStop(0.9, rgbStr(col))
      g.addColorStop(1, rgbStr(col, 0))
      ctx.fillStyle = g
    } else ctx.fillStyle = rgbStr(col)
    ctx.fillRect(-1, -h, 2, h * 2)
  }
  bar(meh, YELLOW, true)
  bar(ok, GREEN, false)
  bar(great, BLUE, false)
  disc(ctx, 8, rgbStr(BLUE))
  let average = 0
  let shown = 0
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  for (const { time, o, error, result } of play.judged) {
    if (time > t) break
    if (o.kind === 'spinner' || result === 'miss') continue
    const was = average
    average = average * 0.9 + error * 0.1
    shown = lerp(was, average, outQuint(clamp01((t - time) / 800)))
    const age = t - time
    if (age > 5100) continue
    const u = clamp01((age - 100) / 5000)
    const w = 14 * outQuint(clamp01(age / 100)) * (1 - u ** 5)
    ctx.fillStyle = rgbStr(RESULT_COLOUR[result], 0.6 * (1 - u))
    ctx.beginPath()
    ctx.roundRect(-w / 2, (error / meh) * 100 - 2, w, 4, 2)
    ctx.fill()
  }
  ctx.restore()
  disc(ctx, 4, rgbStr(darken(BLUE, 0.3)))
  ctx.translate(-11, (shown / meh) * 100)
  chevron(ctx, 0, 3, 6, 1.6, '#fff')
  ctx.restore()
}

const clock = (ms: number) => {
  const s = Math.floor(Math.abs(ms) / 1000)
  return `${ms < 0 && s ? '-' : ''}${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function drawHud(f: Frame, bm: Beatmap, play: Play) {
  const { ctx, t, W, H } = f
  const k = H / 768
  const w = W / k
  ctx.save()
  ctx.scale(k, k)

  const judged = countUntil(play.judged, t)
  const combos = countUntil(play.combo, t)
  const combo = combos ? play.combo[combos - 1] : { time: 0, value: 0, broke: false }
  // lazer's standardised score: half combo, half accuracy, out of a million
  const scoreAt = (n: number) => {
    const s = play.totals[n - 1]
    return s ? (5e5 * (s.best / play.fullCombo) ** 1.5 * s.accuracy + 5e5 * s.accuracy ** 5) * (n / play.judged.length) : 0
  }
  // counters roll to their new value over 250ms
  const rolled = judged ? outQuint(clamp01((t - play.judged[judged - 1].time) / 250)) : 1
  const score = Math.round(lerp(scoreAt(judged - 1), scoreAt(judged), rolled))
  const accuracy = (100 * lerp(play.totals[judged - 2]?.accuracy ?? 1, play.totals[judged - 1]?.accuracy ?? 1, rolled)).toFixed(2).split('.')

  // top left: two wedges, score, health
  wedge(ctx, -50, 15)
  wedge(ctx, -46, 20)
  counter(f, String(score), '#'.repeat(Math.max(6, String(score).length)), 250, 50)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 28.5, 45, 3)
  drawHealth(f, play, judged, k)

  // top right: accuracy (small decimals) and pp
  const right = w - 20
  const accLeft = right - CELL - counterWidth('.00') * 0.5 - counterWidth('100')
  label(f, 'ACCURACY', accLeft, 20)
  counter(f, '%', '#', right, 32)
  ctx.save()
  ctx.translate(right - CELL, 34)
  ctx.scale(0.5, 0.5)
  counter(f, `.${accuracy[1]}`, '.##', 0, 0)
  ctx.restore()
  counter(f, accuracy[0], '###', accLeft + counterWidth('100'), 32)
  ctx.save()
  ctx.translate(right, 72)
  ctx.scale(0.8, 0.8)
  const pp = String(Math.round(score / 1e4))
  label(f, 'PP', -counterWidth('###'), 0)
  counter(f, pp, '###', 0, 12)
  ctx.restore()

  // bottom left: combo, bumping up on every hit
  ctx.save()
  ctx.translate(36, 768 - 66 - 42 * 1.3)
  ctx.scale(1.3, 1.3)
  label(f, 'COMBO', 0, 0)
  const age = t - combo.time
  const bump = !combos ? 1 : 1 + (combo.value ? 0.1 * (1 - outQuint(clamp01(age / 500))) : -0.2 * (1 - outQuint(clamp01(age / 2000))))
  ctx.translate(0, 12)
  ctx.scale(bump, bump)
  // a break counts down to zero and flashes red
  const from = combo.broke ? (play.combo[combos - 2]?.value ?? 0) : combo.value
  const comboText = `${Math.round(lerp(from, combo.value, outQuint(clamp01(age / 250))))}x`
  const flash = combo.broke ? 1 - outQuint(clamp01(age / 2000)) : 0
  counter(f, comboText, '#'.repeat(comboText.length), counterWidth(comboText), 0, flash > 0.01 ? mix(WHITE, [255, 0, 0], Math.round(flash * 10) / 10) : WHITE)
  ctx.restore()

  // bottom right: ArgonKeyCounterDisplay (B3 is smoke, which autoplay never uses)
  for (let key = 0; key < 3; key++) {
    let count = 0
    let held = false
    let sinceUp = Infinity
    for (const p of play.presses) {
      if (p.key !== key || p.from > t) continue
      count++
      if (t <= p.to) held = true
      else sinceUp = Math.min(sinceUp, t - p.to)
    }
    const on = held ? 1 : 1 - outQuint(clamp01(sinceUp / 250))
    ctx.save()
    ctx.translate(w - 36 - 52.5 * (3 - key) - 2 * (2 - key), 768 - 66 - 45)
    ctx.globalAlpha = 0.5 + 0.5 * on
    ctx.fillStyle = '#fff'
    ctx.beginPath()
    ctx.roundRect(0, 4 * on, 52.5, 6, 3)
    ctx.fill()
    ctx.globalAlpha = 1
    text(ctx, `B${key + 1}`, 0, 11, 15, 700, rgbStr(mix(BLUE0, WHITE, on)), 'left', 'top')
    text(ctx, String(count), 0, 45, 21, 700, '#fff', 'left', 'bottom')
    ctx.restore()
  }

  // bottom: ArgonSongProgress
  const pw = w * 0.9
  const px = (w - pw) / 2
  const done = clamp01((t - play.first) / (play.last - play.first))
  text(ctx, clock(t - play.first), px, 738, 18, 700, '#fff', 'left', 'bottom')
  text(ctx, clock(Math.max(0, play.last - t)), px + pw, 738, 18, 700, '#fff', 'right', 'bottom')
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(px, 748, pw, 10, 5)
  ctx.clip()
  ctx.fillStyle = 'rgba(51,51,51,0.3)'
  ctx.fillRect(px, 748, pw, 10)
  ctx.fillStyle = 'rgb(230,230,230)'
  ctx.beginPath()
  ctx.roundRect(px, 748, pw * done, 10, 5)
  ctx.fill()
  ctx.restore()

  // both sides: hit error
  drawHitError(f, play, bm.od)
  ctx.translate(w, 0)
  ctx.scale(-1, 1)
  drawHitError(f, play, bm.od)
  ctx.restore()
}

// ---------- frame ----------

export function renderArgonStd(f: Frame, bm: Beatmap, pro: boolean, mixed: boolean) {
  const { t } = f
  const g = geometry(f.W, f.H, bm.cs)
  const preempt = preemptOf(bm.ar)
  const fadeIn = fadeInOf(preempt)
  const play = playOf(bm, mixed)

  drawFollowPoints(f, g, bm, preempt)
  drawJudgements(f, g, play, 'rings', pro)

  const visible = bm.objects.filter((o) => t >= o.time - preempt && t <= o.endTime + 800)
  for (const o of visible) if (o.kind === 'spinner') drawSpinner(f, g, bm, o, preempt)
  for (let i = visible.length - 1; i >= 0; i--) {
    const o = visible[i]
    if (o.kind === 'slider') drawSlider(f, g, bm, o, preempt, play.dropped.get(o))
    else if (o.kind === 'circle') {
      const [x, y] = toScreen(g, o.x, o.y)
      const j = play.of.get(o)!
      const missed = j.result === 'miss'
      const alpha = clamp01((t - (o.time - preempt)) / fadeIn) * (missed ? 1 - clamp01((t - j.time) / 100) : 1)
      drawCirclePiece(f, x, y, g.ck, accentOf(f, o), o.comboNumber, true, alpha, missed ? -1 : t - j.time)
    }
  }
  drawJudgements(f, g, play, 'text', pro)
  for (let i = visible.length - 1; i >= 0; i--) if (visible[i].kind !== 'spinner') drawApproach(f, g, visible[i], preempt, play.of.get(visible[i])!)

  drawHud(f, bm, play)
  drawCursor(f, g, bm, play)
}
