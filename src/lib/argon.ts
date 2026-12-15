// osu!lazer's "argon" and "argon pro" skins are drawn by the game's code, so lazer can't export
// them. This rebuilds them as a normal skin (images + skin.ini) using the sizes and colours from
// lazer's source (osu.Game.Rulesets.*/Skinning/Argon), plus argon's own sounds and score font
// from ppy/osu-resources (CC BY-NC 4.0).
import { makeSkin, type LazerBase, type Skin, type SkinFile } from './skin'
import { ensureSection, formatColour, getSection, parseIni, serializeIni, setValue, deleteKey, entries } from './ini'

type RGB = [number, number, number]

const argonFiles = import.meta.glob('../assets/defaults/argon/**/*', { query: '?url', import: 'default' }) as Record<string, () => Promise<string>>
const proFiles = import.meta.glob('../assets/defaults/argon-pro/**/*', { query: '?url', import: 'default' }) as Record<string, () => Promise<string>>
const argonImages = Object.fromEntries(Object.entries(argonFiles).filter(([p]) => p.includes('/argon/img/')))

// ---- numbers from lazer ----
const R = 64 // OsuHitObject.OBJECT_RADIUS
const D = R * 2
const BORDER = D * (2 / 58)
const GRADIENT = BORDER * 2.5
const OUTER_GRADIENT = D - BORDER * 4
const INNER_GRADIENT = OUTER_GRADIENT - GRADIENT * 2
const INNER_FILL = INNER_GRADIENT - GRADIENT * 2

const PINK = '#FC618F'
const PINK_DARK = '#BB1A41'

/** ArgonSkin combo colours. */
export const ARGON_COMBO: RGB[] = [
  [241, 116, 0],
  [0, 241, 53],
  [0, 82, 241],
  [241, 0, 0],
  [232, 235, 0],
  [92, 0, 241],
]

const MANIA = {
  special: [169, 106, 255],
  yellow: [255, 197, 40],
  orange: [252, 109, 1],
  pink: [213, 35, 90],
  purple: [203, 60, 236],
  cyan: [72, 198, 255],
  green: [100, 192, 92],
} satisfies Record<string, RGB>
type ManiaColour = keyof typeof MANIA

/** ManiaArgonSkinTransformer.getColourForLayout, per key count. */
const MANIA_LAYOUT: Record<number, ManiaColour[]> = {
  1: ['yellow'],
  2: ['green', 'cyan'],
  3: ['green', 'special', 'cyan'],
  4: ['yellow', 'orange', 'pink', 'purple'],
  5: ['pink', 'orange', 'yellow', 'green', 'cyan'],
  6: ['pink', 'orange', 'green', 'cyan', 'orange', 'pink'],
  7: ['pink', 'orange', 'pink', 'special', 'pink', 'orange', 'pink'],
  8: ['purple', 'pink', 'orange', 'green', 'cyan', 'orange', 'pink', 'purple'],
}

// osu! "Darken": divides each channel by (1 + amount).
const grey = (v: number) => `rgb(${Math.round(v * 255)},${Math.round(v * 255)},${Math.round(v * 255)})`
const dk = (a: number) => 1 / (1 + a)
const rgba = ([r, g, b]: RGB, a = 1) => `rgba(${r},${g},${b},${a})`
const darken = ([r, g, b]: RGB, a: number): RGB => [r * dk(a), g * dk(a), b * dk(a)]
const lighten = ([r, g, b]: RGB, a: number): RGB => [Math.min(255, r * (1 + a)), Math.min(255, g * (1 + a)), Math.min(255, b * (1 + a))]

type Ctx = OffscreenCanvasRenderingContext2D

/** Draw at 2x into a canvas of `w`×`h` logical pixels and return PNG bytes. */
async function png(w: number, h: number, draw: (c: Ctx) => void): Promise<Uint8Array> {
  const cv = new OffscreenCanvas(Math.max(1, Math.round(w * 2)), Math.max(1, Math.round(h * 2)))
  const c = cv.getContext('2d')!
  c.scale(2, 2)
  draw(c)
  return new Uint8Array(await (await cv.convertToBlob({ type: 'image/png' })).arrayBuffer())
}

function disc(c: Ctx, x: number, y: number, d: number, fill: string | CanvasGradient) {
  c.beginPath()
  c.arc(x, y, d / 2, 0, Math.PI * 2)
  c.fillStyle = fill
  c.fill()
}
function ring(c: Ctx, x: number, y: number, d: number, thickness: number, stroke: string | CanvasGradient) {
  c.beginPath()
  c.arc(x, y, d / 2 - thickness / 2, 0, Math.PI * 2)
  c.lineWidth = thickness
  c.strokeStyle = stroke
  c.stroke()
}
function vgrad(c: Ctx, y0: number, y1: number, a: string, b: string) {
  const g = c.createLinearGradient(0, y0, 0, y1)
  g.addColorStop(0, a)
  g.addColorStop(1, b)
  return g
}
function chevron(c: Ctx, x: number, y: number, w: number, h: number, dir: 'right' | 'down', stroke: string | CanvasGradient, width: number) {
  c.beginPath()
  if (dir === 'right') {
    c.moveTo(x - w / 2, y - h / 2)
    c.lineTo(x + w / 2, y)
    c.lineTo(x - w / 2, y + h / 2)
  } else {
    c.moveTo(x - w / 2, y - h / 2)
    c.lineTo(x, y + h / 2)
    c.lineTo(x + w / 2, y - h / 2)
  }
  c.lineWidth = width
  c.lineCap = 'round'
  c.lineJoin = 'round'
  c.strokeStyle = stroke
  c.stroke()
}
function roundRect(c: Ctx, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath()
  c.roundRect(x, y, w, h, r)
}
function text(c: Ctx, s: string, x: number, y: number, size: number, weight: number, fill: string | CanvasGradient) {
  c.font = `${weight} ${size}px Torus, "Outfit Variable", sans-serif`
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillStyle = fill
  c.fillText(s, x, y)
}

/**
 * Wait for a whole batch of png()s. Browsers encode canvases as a low-priority job (about a second
 * each while the preview is animating), so start them all first instead of awaiting one by one.
 */
async function encodeAll(images: Record<string, Promise<Uint8Array>>): Promise<Record<string, Uint8Array>> {
  return Object.fromEntries(await Promise.all(Object.entries(images).map(async ([k, v]) => [k, await v] as const)))
}

async function drawOsu(pro: boolean): Promise<Record<string, Uint8Array>> {
  const out: Record<string, Promise<Uint8Array>> = {}
  const C = D / 2

  // hitcircle: drawn in greys, osu! multiplies it by the combo colour (ArgonMainCirclePiece).
  out['hitcircle@2x.png'] = png(D, D, (c) => {
    disc(c, C, C, D - 1, grey(dk(4)))
    disc(c, C, C, OUTER_GRADIENT, vgrad(c, C - OUTER_GRADIENT / 2, C + OUTER_GRADIENT / 2, grey(1), grey(dk(0.1))))
    disc(c, C, C, INNER_GRADIENT, vgrad(c, C - INNER_GRADIENT / 2, C + INNER_GRADIENT / 2, grey(dk(0.5)), grey(dk(0.6))))
    disc(c, C, C, INNER_FILL, grey(dk(4)))
  })
  // the white border is not tinted
  out['hitcircleoverlay@2x.png'] = png(D, D, (c) => ring(c, C, C, D, BORDER, '#fff'))

  for (let i = 0; i <= 9; i++) {
    out[`default-${i}@2x.png`] = png(34, 48, (c) => text(c, String(i), 17, 26, 52, 700, '#fff'))
  }

  // slider ball (ArgonSliderBall): accent gradient fill, white border, angle-right icon
  const B = OUTER_GRADIENT
  out['sliderb@2x.png'] = png(B, B, (c) => {
    disc(c, B / 2, B / 2, B, vgrad(c, 0, B, grey(1), grey(dk(0.5))))
    ring(c, B / 2, B / 2, B, GRADIENT, '#fff')
    chevron(c, B / 2, B / 2, 14, 30, 'right', '#fff', 7)
  })
  // follow circle (ArgonFollowCircle): 4px gradient border, 30% fill
  const F = B * 2.4
  out['sliderfollowcircle@2x.png'] = png(F, F, (c) => {
    disc(c, F / 2, F / 2, F, vgrad(c, 0, F, 'rgba(252,97,143,0.18)', 'rgba(187,26,65,0.18)'))
    ring(c, F / 2, F / 2, F, 4, vgrad(c, 0, F, PINK, PINK_DARK))
  })
  out['sliderscorepoint@2x.png'] = png(14, 14, (c) => ring(c, 7, 7, 12, 2.5, '#fff'))
  // reverse arrow (ArgonReverseArrow): white pill with a dark double chevron
  out['reversearrow@2x.png'] = png(D, D, (c) => {
    roundRect(c, C - 20, C - 10, 40, 20, 10)
    c.fillStyle = '#fff'
    c.fill()
    chevron(c, C - 3, C, 5, 9, 'right', '#222', 2.6)
    chevron(c, C + 4, C, 5, 9, 'right', '#222', 2.6)
  })
  // follow point (ArgonFollowPoint): pink chevron
  out['followpoint@2x.png'] = png(16, 16, (c) => chevron(c, 8, 8, 5, 9, 'right', vgrad(c, 3, 13, PINK, PINK_DARK), 2.6))

  // cursor (ArgonCursor, OsuCursor.SIZE = 28)
  const S = 28
  out['cursor@2x.png'] = png(S + 16, S + 16, (c) => {
    const m = (S + 16) / 2
    disc(c, m, m, S, 'rgba(100,39,57,0.4)')
    ring(c, m, m, S, 6 * (S / 56), vgrad(c, m - S / 2, m + S / 2, PINK, PINK_DARK))
    ring(c, m, m, S - 6, 1, 'rgba(255,255,255,0.8)')
    c.shadowColor = 'rgba(171,255,255,0.6)'
    c.shadowBlur = 8
    disc(c, m, m, S * 0.2, '#fff')
  })

  // judgements (ArgonJudgementPiece colours): argon pro shows nothing for a perfect hit
  const judge = (label: string, colour: string) =>
    png(170, 30, (c) => {
      c.letterSpacing = '5px'
      text(c, label, 87.5, 16, 20, 700, colour)
    })
  for (const n of ['hit300', 'hit300k', 'hit300g']) out[`${n}@2x.png`] = pro ? png(1, 1, () => {}) : judge('GREAT', '#66CCFF')
  out['hit100@2x.png'] = judge('OK', '#88B300')
  out['hit100k@2x.png'] = judge('OK', '#88B300')
  out['hit50@2x.png'] = judge('MEH', '#FFCC22')
  out['hit0@2x.png'] = judge('MISS', '#ED1121')
  const mania: [string, string, string][] = [
    ['300g', 'PERFECT', '#99EEFF'],
    ['300', 'GREAT', '#66CCFF'],
    ['200', 'GOOD', '#B3D944'],
    ['100', 'OK', '#88B300'],
    ['50', 'MEH', '#FFCC22'],
    ['0', 'MISS', '#ED1121'],
  ]
  for (const [n, label, colour] of mania) out[`mania-hit${n}@2x.png`] = pro && n.startsWith('300')
      ? png(1, 1, () => {})
      : png(260, 40, (c) => {
          c.letterSpacing = '10px'
          text(c, label, 135, 21, 28, 400, colour)
        })

  // spinner, mapped onto lazer's legacy "new style" layers (LegacyNewStyleSpinner), bottom to top:
  //   spinner-glow    fades in with spin progress (tinted blue, additive) -> argon's progress arcs
  //   spinner-bottom  turns at a sixth of the spin                        -> pink fill, ring arcs
  //   spinner-top     turns at half the spin                              -> argon's 25 ticks
  //   spinner-middle2 turns with the spin                                 -> centre rings
  // The glow is the lowest layer, so nothing above it may be opaque or the arcs disappear.
  // These layers are drawn at 0.625 playfield units per pixel; argon's spinner is 384 units wide.
  const U = 1 / 0.625
  const SP = 704
  const SC = SP / 2
  const RAD = 192 * U
  const RING = 184 * U
  const arc = (c: Ctx, r: number, centreDeg: number, spanFrac: number, width: number, stroke: string) => {
    const half = spanFrac * Math.PI
    const mid = (centreDeg * Math.PI) / 180
    c.beginPath()
    c.arc(SC, SC, r - width / 2, mid - half, mid + half)
    c.lineWidth = width
    c.lineCap = 'round'
    c.strokeStyle = stroke
    c.stroke()
  }
  out['spinner-bottom@2x.png'] = png(SP, SP, (c) => {
    const g = c.createRadialGradient(SC, SC, RING * 0.94, SC, SC, SC)
    g.addColorStop(0, 'rgba(252,97,143,0.22)')
    g.addColorStop(1, 'rgba(252,97,143,0)')
    disc(c, SC, SC, SP, g)
    // ArgonSpinnerRingArc: thin white arcs over 31% of the circle, top and bottom
    arc(c, RING, -90, 0.31, 3.7 * U, '#fff')
    arc(c, RING, 90, 0.31, 3.7 * U, '#fff')
    // (argon's grey progress-arc backgrounds are left out: this layer turns, so they'd drift off the glow)
  })
  out['spinner-glow@2x.png'] = png(SP, SP, (c) => {
    c.shadowColor = 'rgba(255,255,255,0.9)'
    c.shadowBlur = 40
    arc(c, RAD, 0, 0.15, 23 * U, '#fff')
    arc(c, RAD, 180, 0.15, 23 * U, '#fff')
  })
  out['spinner-top@2x.png'] = png(SP, SP, (c) => {
    // ArgonSpinnerTicks: 25 rounded outlines, 30x5, tilted 30 degrees off the radius
    const n = 25
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2
      c.save()
      c.translate(SC + Math.sin(a) * RING * 0.75, SC + Math.cos(a) * RING * 0.75)
      c.rotate(-a - (120 * Math.PI) / 180)
      roundRect(c, -14 * U, -1.5 * U, 28 * U, 3 * U, 1.5 * U)
      c.lineWidth = 2 * U
      c.strokeStyle = '#fff'
      c.shadowColor = 'rgba(255,255,255,0.3)'
      c.shadowBlur = 40
      c.stroke()
      c.restore()
    }
  })
  out['spinner-middle2@2x.png'] = png(120, 120, (c) => {
    ring(c, 60, 60, 25.6 * U, 8 * U, '#fff')
    ring(c, 60, 60, 32 * U, 2.4 * U, '#fff')
  })
  out['spinner-middle@2x.png'] = png(1, 1, () => {})
  out['spinner-approachcircle@2x.png'] = png(1, 1, () => {})
  out['spinner-spin@2x.png'] = png(160, 40, (c) => text(c, 'SPIN', 80, 21, 28, 700, '#fff'))
  out['spinner-clear@2x.png'] = png(200, 40, (c) => text(c, 'CLEAR', 100, 21, 28, 700, '#fff'))

  // health bar: slim argon-style line
  out['scorebar-bg@2x.png'] = png(640, 24, (c) => {
    roundRect(c, 8, 10, 600, 6, 3)
    c.fillStyle = 'rgba(255,255,255,0.12)'
    c.fill()
  })
  out['scorebar-colour@2x.png'] = png(600, 6, (c) => {
    roundRect(c, 0, 0, 600, 6, 3)
    const g = c.createLinearGradient(0, 0, 600, 0)
    g.addColorStop(0, PINK_DARK)
    g.addColorStop(1, PINK)
    c.fillStyle = g
    c.fill()
  })
  return encodeAll(out)
}

async function drawMania(): Promise<Record<string, Uint8Array>> {
  const out: Record<string, Promise<Uint8Array>> = {}
  const W = 60 // ColumnWidth in argon
  const NH = 42 // ArgonNotePiece.NOTE_HEIGHT
  const CR = 3.4
  for (const [name, col] of Object.entries(MANIA) as [ManiaColour, RGB][]) {
    const note = png(W, NH, (c) => {
      roundRect(c, 1, 0, W - 2, NH, CR)
      c.fillStyle = vgrad(c, 0, NH, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.9)')
      c.fill()
      roundRect(c, 1, 0, W - 2, NH * 0.82, CR)
      c.fillStyle = vgrad(c, 0, NH * 0.82, rgba(lighten(col, 0.15)), rgba(col))
      c.fill()
      chevron(c, W / 2, NH * 0.41, 12, 6, 'down', rgba(darken(col, 2.5)), 3)
    })
    out[`argon/mania-note-${name}@2x.png`] = note
    out[`argon/mania-note-${name}H@2x.png`] = note
    out[`argon/mania-note-${name}L@2x.png`] = png(W, 16, (c) => {
      c.fillStyle = rgba(darken(col, 1.2), 0.85)
      c.fillRect(4, 0, W - 8, 16)
      c.fillStyle = rgba(col)
      c.fillRect(4, 0, 2, 16)
      c.fillRect(W - 6, 0, 2, 16)
    })
    out[`argon/mania-key-${name}@2x.png`] = png(W, 78, (c) => {
      c.fillStyle = 'rgba(14,14,18,0.95)'
      c.fillRect(0, 0, W, 78)
      roundRect(c, 6, 10, W - 12, 6, 3)
      c.fillStyle = rgba(col, 0.45)
      c.fill()
    })
    out[`argon/mania-key-${name}D@2x.png`] = png(W, 78, (c) => {
      c.fillStyle = vgrad(c, 0, 78, rgba(col, 0.55), 'rgba(14,14,18,0.95)')
      c.fillRect(0, 0, W, 78)
      roundRect(c, 6, 10, W - 12, 6, 3)
      c.fillStyle = rgba(lighten(col, 0.3))
      c.fill()
    })
  }
  out['argon/mania-blank@2x.png'] = png(1, 1, () => {})
  return encodeAll(out)
}

function maniaIni(): string {
  let s = ''
  for (const [k, cols] of Object.entries(MANIA_LAYOUT)) {
    const keys = Number(k)
    const special = (i: number) => keys % 2 === 1 && i === (keys - 1) / 2 && keys >= 3
    const widths = cols.map((_, i) => (special(i) ? 120 : 60))
    s += `[Mania]\r\nKeys: ${keys}\r\nColumnStart: 136\r\nColumnWidth: ${widths.join(',')}\r\nColumnLineWidth: ${Array(keys + 1).fill(0).join(',')}\r\nColumnSpacing: ${Array(keys - 1).fill(1).join(',')}\r\nHitPosition: 402\r\nScorePosition: 300\r\nComboPosition: 130\r\nLightingNWidth: ${widths.join(',')}\r\nJudgementLine: 1\r\nColourJudgementLine: 255,255,255\r\nColourColumnLine: 0,0,0,0\r\nColourBarline: 255,255,255,40\r\nKeysUnderNotes: 1\r\n`
    cols.forEach((name, i) => {
      const col = MANIA[name] as RGB
      s += `Colour${i + 1}: ${darken(col, 6).map(Math.round).join(',')},200\r\nColourLight${i + 1}: ${col.join(',')}\r\n`
      s += `NoteImage${i}: argon/mania-note-${name}\r\nNoteImage${i}H: argon/mania-note-${name}H\r\nNoteImage${i}L: argon/mania-note-${name}L\r\nNoteImage${i}T: argon/mania-blank\r\nKeyImage${i}: argon/mania-key-${name}\r\nKeyImage${i}D: argon/mania-key-${name}D\r\n`
    })
    s += '\r\n'
  }
  return s
}

function skinIni(name: string): string {
  const combos = ARGON_COMBO.map((c, i) => `Combo${i + 1}: ${formatColour(c)}`).join('\r\n')
  return (
    `[General]\r\nName: ${name}\r\nAuthor: team osu! (rebuilt by osu! skin studio)\r\nVersion: latest\r\nCursorCentre: 1\r\nCursorExpand: 1\r\nCursorRotate: 0\r\nAllowSliderBallTint: 1\r\nSliderBallFlip: 1\r\nHitCircleOverlayAboveNumber: 1\r\n\r\n` +
    `[Colours]\r\n${combos}\r\nSliderBorder: 255,255,255\r\nSliderTrackOverride: 28,28,34\r\nSpinnerBackground: 20,20,26\r\nSongSelectActiveText: 255,255,255\r\nSongSelectInactiveText: 170,170,170\r\n\r\n` +
    `[Fonts]\r\nHitCirclePrefix: default\r\nHitCircleOverlap: 2\r\nScorePrefix: score\r\nScoreOverlap: 0\r\nComboPrefix: score\r\nComboOverlap: 0\r\n\r\n` +
    maniaIni()
  )
}

async function fetchAll(globbed: Record<string, () => Promise<string>>, base: string, tick: () => void): Promise<Record<string, Uint8Array>> {
  const out: Record<string, Uint8Array> = {}
  await Promise.all(
    Object.entries(globbed).map(async ([path, load]) => {
      const rel = path.slice(path.indexOf(base) + base.length)
      const res = await fetch(await load())
      if (!res.ok) throw new Error(`Couldn't load ${rel}`)
      out[rel.replace(/^img\/|^sounds\//, '')] = new Uint8Array(await res.arrayBuffer())
      tick()
    }),
  )
  return out
}

export type BuiltinId = 'argon' | 'argon-pro' | 'argon-images'

export const BUILTINS: { id: BuiltinId; name: string; description: string }[] = [
  { id: 'argon', name: 'osu! argon', description: 'The real thing: lazer draws it, spinner and HUD included. Change its colours and hitsounds.' },
  { id: 'argon-pro', name: 'osu! argon pro', description: 'Same, with argon pro’s punchier hitsounds.' },
  { id: 'argon-images', name: 'osu! argon as images', description: 'Argon redrawn as image files, to mix its parts into other skins.' },
]

const enc = (s: string) => new TextEncoder().encode(s)

/**
 * A skin lazer draws itself, exactly like lazer's own export: skin.ini + skininfo.json naming
 * ArgonSkin / ArgonProSkin. lazer still reads combo colours from skin.ini and hitsounds from the
 * skin's own files, so those stay editable.
 */
export function buildLazerSkin(base: Exclude<LazerBase, 'triangles'>): Skin {
  const pro = base === 'argon-pro'
  const name = pro ? 'osu! argon pro (custom)' : 'osu! argon (custom)'
  const files = new Map<string, SkinFile>()
  const put = (path: string, data: Uint8Array) => files.set(path.toLowerCase(), { path, data })
  const combos = ARGON_COMBO.map((c, i) => `Combo${i + 1}: ${formatColour(c)}`).join('\r\n')
  put('skin.ini', enc(`\uFEFF[General]\r\nName: ${name}\r\nAuthor: \r\nVersion: latest\r\n\r\n[Colours]\r\n${combos}\r\n\r\n[Fonts]\r\n\r\n[CatchTheBeat]\r\n`))
  put(
    'skininfo.json',
    enc(JSON.stringify({ Name: name, Creator: '', InstantiationInfo: pro ? 'osu.Game.Skinning.ArgonProSkin, osu.Game' : 'osu.Game.Skinning.ArgonSkin, osu.Game' }, null, 2)),
  )
  return makeSkin(files, name)
}

let sprites: Promise<Skin> | null = null

/** The few real images argon has (digits, approach circle, cursor trail), for drawing it with code. */
export function argonSprites(): Promise<Skin> {
  if (!sprites) {
    sprites = fetchAll(argonImages, '/defaults/argon/', () => {}).then((r) =>
      makeSkin(new Map(Object.entries(r).map(([path, data]) => [path.toLowerCase(), { path, data }])), 'argon sprites'),
    )
    // let a failed download be retried
    sprites.catch(() => (sprites = null))
  }
  return sprites
}

const standIns = new Map<string, Promise<Skin>>()

/**
 * A lazer-drawn argon skin as images: the image rebuild with the skin's own colours and sounds on
 * top. The preview passes `sounds: false`, which skips downloading argon's hitsounds.
 */
export async function argonPreviewSkin(skin: Skin, base: 'argon' | 'argon-pro', sounds = true): Promise<Skin> {
  const key = `${base}|${sounds}`
  let build = standIns.get(key)
  if (!build) {
    build = buildArgon(base, undefined, sounds)
    standIns.set(key, build)
    // let a failed download be retried
    build.catch(() => standIns.delete(key))
  }
  const images = await build
  const files = new Map(images.files)
  for (const [k, f] of skin.files) if (!/\.(png|jpe?g|ini|json)$/i.test(k)) files.set(k, f)
  // keep the rebuild's [Mania] layout, take [Colours] from the real skin
  const doc = parseIni(new TextDecoder().decode(images.files.get('skin.ini')!.data))
  const own = skin.files.get('skin.ini')
  const ownColours = own ? getSection(parseIni(new TextDecoder().decode(own.data)), 'Colours') : undefined
  if (ownColours && entries(ownColours).some(([k]) => /^Combo\d$/i.test(k))) {
    const col = ensureSection(doc, 'Colours')
    for (let i = 1; i <= 8; i++) deleteKey(col, `Combo${i}`)
    for (const [k, v] of entries(ownColours)) setValue(col, k, v)
  }
  files.set('skin.ini', { path: 'skin.ini', data: enc(serializeIni(doc)) })
  return { ...images, id: skin.id, name: skin.name, files, rev: skin.rev }
}

/** Build the argon (or argon pro) skin as regular files. */
export async function buildArgon(id: 'argon' | 'argon-pro', onProgress?: (fraction: number, detail: string) => void, sounds = true): Promise<Skin> {
  try {
    await Promise.all(['400', '700'].map((w) => document.fonts.load(`${w} 52px Torus`)))
  } catch {
    // falls back to Outfit
  }
  const name = id === 'argon-pro' ? 'osu! argon pro (as images)' : 'osu! argon (as images)'
  // two drawing steps plus one per downloaded file
  const sharedFiles = sounds ? argonFiles : argonImages
  const extraFiles = sounds && id === 'argon-pro' ? proFiles : {}
  const total = 2 + Object.keys(sharedFiles).length + Object.keys(extraFiles).length
  let done = 0
  const tick = () => onProgress?.(++done / total, done < total ? `Loading sounds and score font (${done} of ${total})…` : 'Putting the skin together…')
  const [osu, mania, shared, pro]: Record<string, Uint8Array>[] = await Promise.all([
    drawOsu(id === 'argon-pro').then((r) => (tick(), r)),
    drawMania().then((r) => (tick(), r)),
    fetchAll(sharedFiles, '/defaults/argon/', tick),
    fetchAll(extraFiles, '/defaults/argon-pro/', tick),
  ])
  const files = new Map<string, SkinFile>()
  const put = (path: string, data: Uint8Array) => files.set(path.toLowerCase(), { path, data })
  for (const [p, d] of Object.entries({ ...shared, ...pro, ...osu, ...mania })) put(p, d)
  put('skin.ini', new TextEncoder().encode(skinIni(name)))
  put(
    'README.txt',
    new TextEncoder().encode(
      `${name}\r\n\r\nosu!lazer's argon skin is drawn by the game's code, so it can't be exported from lazer.\r\nThis is a rebuild as a regular skin, made with osu! skin studio (https://osuskinstudio.vercel.app).\r\nShapes, sizes and colours follow lazer's source. Sounds and the score font come from ppy/osu-resources,\r\n(c) ppy Pty Ltd, licensed CC BY-NC 4.0: https://creativecommons.org/licenses/by-nc/4.0/\r\n`,
    ),
  )
  return makeSkin(files, name)
}
