// Built-in demo map: shows circles, combo numbers, every slider curve type,
// repeats, a stream, jumps and a spinner (osu!/catch), plus a mania chart with
// stairs, chords, trills and hold notes for any key count.

import { parseOsu, assignCombos, type Beatmap, type HitObject } from './beatmap'

const BEAT = 375 // 160 BPM

const STD = `osu file format v14

[General]
Mode: 0

[Metadata]
Title:Skin preview
Artist:osu! skin editor
Creator:demo
Version:Showcase

[Difficulty]
HPDrainRate:5
CircleSize:4
OverallDifficulty:8
ApproachRate:8.5
SliderMultiplier:1.6
SliderTickRate:1

[TimingPoints]
0,${BEAT},4,2,0,60,1,0

[HitObjects]
100,110,1000,5,0
210,80,1375,1,0
320,110,1750,1,0
410,160,2125,2,0,B|470:250|390:330,1,240
250,300,3062,6,0,L|90:300,3,160
150,210,4562,5,0
182,176,4656,1,0
218,160,4750,1,0
254,164,4844,1,0
286,184,4937,1,0
330,230,5250,6,0,P|400:150|470:230,1,220
80,300,6000,5,0
430,80,6375,1,0
80,80,6750,5,0
430,300,7125,1,0
256,192,7600,12,0,9800
256,192,10300,5,0
160,250,10675,2,0,B|120:150|200:90|300:120,1,260
360,200,11500,1,0
`

export const DEMO_LOOP_MS = 12400

let cachedStd: Beatmap | null = null
export function demoStd(): Beatmap {
  if (!cachedStd) cachedStd = parseOsu(STD)
  return cachedStd
}

/** Mania demo chart for any key count. */
export function demoMania(keys: number): HitObject[] {
  const out: HitObject[] = []
  const q = BEAT / 2 // 1/2 beats
  const add = (time: number, column: number, len = 0) =>
    out.push({ kind: len ? 'hold' : 'circle', x: ((column + 0.5) * 512) / keys, y: 192, time, endTime: time + len, newCombo: false, comboIndex: 0, comboNumber: 0, column })
  let t = 1000
  // stairs up and down
  for (let i = 0; i < keys * 2; i++) {
    add(t, i < keys ? i : keys * 2 - 1 - i)
    t += q / 2
  }
  t += q
  // chords / jumps
  for (let i = 0; i < 4; i++) {
    add(t, i % keys)
    add(t, (keys - 1 - (i % keys) + keys) % keys)
    t += q
  }
  // holds of different lengths, one per column
  for (let c = 0; c < keys; c++) add(t + c * (q / 2), c, BEAT * (1 + (c % 3) * 0.5))
  t += BEAT * 3
  // trill over long holds on the outer columns
  add(t, 0, BEAT * 3)
  if (keys > 1) add(t, keys - 1, BEAT * 3)
  for (let i = 0; i < 12 && keys > 2; i++) add(t + (i * BEAT) / 4, 1 + (i % (keys - 2)))
  t += BEAT * 3.5
  // a full chord to finish
  for (let c = 0; c < keys; c++) add(t, c)
  out.sort((a, b) => a.time - b.time)
  assignCombos(out)
  return out
}
