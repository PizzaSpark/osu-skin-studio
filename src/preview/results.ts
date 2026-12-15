// What the pretend player does in the preview: which hits are perfect, which are 100s, 50s and
// misses, and the combo, score and health that follow. Everything is worked out once per map from
// fixed patterns, so seeking always shows the same play.

import type { Beatmap, HitObject } from '@/lib/beatmap'
import { clamp01 } from './common'

export type Result = 'great' | 'ok' | 'meh' | 'miss'

export interface Judgement {
  o: HitObject
  result: Result
  /** When the result appears: on the hit, or once the hit window has passed for a miss. */
  time: number
  /** ms early (negative) or late. */
  error: number
}

export interface Play {
  judged: Judgement[]
  of: Map<HitObject, Judgement>
  /** Sliders let go of just before the end, and when. */
  dropped: Map<HitObject, number>
  /** Every combo change, with the combo after it. */
  combo: { time: number; value: number; broke: boolean }[]
  /** Totals after each judgement (same index as `judged`). */
  totals: { health: number; accuracy: number; points: number; best: number }[]
  /** Combo of a perfect play. */
  fullCombo: number
  presses: { key: number; from: number; to: number }[]
  first: number
  last: number
}

// spread so that, on the demo map, the 50 and the miss land on circles with room around them
const PATTERN: Result[] = ['great', 'ok', 'great', 'meh', 'great', 'great', 'great', 'great', 'great', 'miss', 'great', 'ok']
export const VALUE: Record<Result, number> = { great: 300, ok: 100, meh: 50, miss: 0 }

/** Repeatable 0..1 noise. */
export const noise = (n: number) => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return v - Math.floor(v)
}

/** osu! hit windows in ms either side of the beat. */
export const hitWindows = (od: number) => ({ great: 80 - 6 * od, ok: 140 - 8 * od, meh: 200 - 10 * od })

function build(bm: Beatmap, mixed: boolean): Play {
  const objs = bm.objects
  const win = hitWindows(bm.od)
  const first = objs[0]?.time ?? 0
  const last = objs.reduce((m, o) => Math.max(m, o.endTime), first + 1)
  const dropped = new Map<HitObject, number>()
  let circles = 0
  let sliders = 0

  const judged = objs.map((o, i): Judgement => {
    const steady = (noise(i) - 0.5) * 18
    if (o.kind === 'spinner') return { o, result: 'great', time: o.endTime, error: 0 }
    if (o.kind === 'slider') {
      // every other slider is let go of too early, which shows the slider end miss
      if (mixed && sliders++ % 2 === 1) dropped.set(o, o.endTime - Math.min(120, o.slider!.spanDuration * 0.3))
      return { o, result: 'great', time: o.time, error: steady }
    }
    const result = mixed ? PATTERN[circles++ % PATTERN.length] : 'great'
    if (result === 'great') return { o, result, time: o.time, error: steady }
    if (result === 'miss') return { o, result, time: o.time + win.meh, error: 0 }
    const off = result === 'ok' ? win.great + (win.ok - win.great) * 0.4 : win.ok + (win.meh - win.ok) * 0.3
    const roomAfter = (objs[i + 1]?.time ?? Infinity) - o.time > 300
    const error = i % 2 && roomAfter ? off : -off
    return { o, result, time: o.time + error, error }
  })
  const of = new Map(judged.map((j) => [j.o, j]))
  judged.sort((a, b) => a.time - b.time)

  const steps: { time: number; hit: boolean }[] = []
  for (const j of judged) {
    const s = j.o.slider
    steps.push({ time: j.time, hit: j.result !== 'miss' })
    // repeats and the end add combo too; a dropped end doesn't, but it doesn't break combo either
    if (s) for (let i = 1; i <= s.repeats; i++) if (i < s.repeats || !dropped.has(j.o)) steps.push({ time: j.o.time + i * s.spanDuration, hit: true })
  }
  steps.sort((a, b) => a.time - b.time)
  let value = 0
  const combo = steps.map(({ time, hit }) => {
    const broke = !hit && value > 0
    value = hit ? value + 1 : 0
    return { time, value, broke }
  })

  let health = 1
  let sum = 0
  let points = 0
  let at = 0
  let best = 0
  const totals = judged.map((j, i) => {
    while (at < combo.length && combo[at].time <= j.time) best = Math.max(best, combo[at++].value)
    health = clamp01(j.result === 'miss' ? health - 0.18 : health + VALUE[j.result] / 6000)
    sum += VALUE[j.result]
    points += VALUE[j.result] * (1 + (combo[at - 1]?.value ?? 0) / 25)
    return { health, accuracy: sum / ((i + 1) * 300), points: Math.round(points), best }
  })

  return {
    judged,
    of,
    dropped,
    combo,
    totals,
    fullCombo: combo.length + dropped.size,
    presses: objs.flatMap((o, i) => {
      const j = of.get(o)!
      if (j.result === 'miss') return []
      const from = o.kind === 'spinner' ? o.time : j.time
      return [{ key: i % 2, from, to: Math.max(dropped.get(o) ?? o.endTime, from + 60) }]
    }),
    first,
    last,
  }
}

const plays = new WeakMap<Beatmap, Map<boolean, Play>>()
export function playOf(bm: Beatmap, mixed: boolean): Play {
  let both = plays.get(bm)
  if (!both) plays.set(bm, (both = new Map()))
  let p = both.get(mixed)
  if (!p) both.set(mixed, (p = build(bm, mixed)))
  return p
}

/** How many entries of a time-sorted list have happened by `t`. */
export function countUntil(list: { time: number }[], t: number): number {
  let lo = 0
  let hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (list[mid].time <= t) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** Health easing towards its current value with a 50ms half-life, like lazer's bar. */
export function healthAt(play: Play, t: number): number {
  const n = countUntil(play.judged, t)
  if (!n) return 1
  const now = play.totals[n - 1].health
  const before = play.totals[n - 2]?.health ?? 1
  return now + (before - now) * 0.5 ** ((t - play.judged[n - 1].time) / 50)
}

// ---------- mania ----------

export type ManiaResult = 'Hit300g' | 'Hit300' | 'Hit200' | 'Hit100' | 'Hit50' | 'Hit0'
const MANIA_PATTERN: ManiaResult[] = ['Hit300g', 'Hit300', 'Hit300g', 'Hit200', 'Hit300g', 'Hit100', 'Hit300', 'Hit300g', 'Hit50', 'Hit300g', 'Hit0', 'Hit300g']
/** A missed mania note is judged once it is this far past the line. */
export const MANIA_MISS_MS = 120

const maniaPlays = new WeakMap<HitObject[], Map<HitObject, ManiaResult>>()
/** Anything not in the map is a perfect 300g. Holds and all but one note of a chord always are. */
export function maniaResults(objects: HitObject[]): Map<HitObject, ManiaResult> {
  let m = maniaPlays.get(objects)
  if (m) return m
  m = new Map()
  let n = 0
  let seen = NaN
  for (const o of [...objects].sort((a, b) => a.time - b.time)) {
    if (o.kind === 'hold' || o.time === seen) continue
    seen = o.time
    m.set(o, MANIA_PATTERN[n++ % MANIA_PATTERN.length])
  }
  maniaPlays.set(objects, m)
  return m
}
