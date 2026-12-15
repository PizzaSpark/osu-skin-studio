import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseIni, serializeIni, maniaSection, getValue } from '@/lib/ini'
import { loadZip, getIni, resolveImage } from '@/lib/skin'
import { buildMix } from '@/lib/mixer'
import { validate } from '@/lib/validate'
import { groupByCategory } from '@/lib/categories'
import { elementsOf } from '@/lib/elements'
import { recolour } from '@/lib/image'
import { demoStd, demoMania } from '@/lib/demo'
import { toCatch, toMania } from '@/lib/beatmap'
import { maniaResults, playOf } from '@/preview/results'

const DIR = process.env.SKIN_TEST_DIR ?? 'D:/APPS/Games/osulazer/exports'
const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.osk')) : []
const extra = 'exports'
const local = existsSync(extra) ? readdirSync(extra).filter((f) => f.endsWith('.osk')).map((f) => `${extra}/${f}`) : []
const all = [...files.map((f) => `${DIR}/${f}`), ...local]

describe('skin.ini', () => {
  it('round-trips byte for byte', () => {
    const src = '\ufeff[General]\r\n    Name: X // keep\r\nVersion: 2.5\r\n\r\n// comment\r\n[Mania]\r\nKeys: 4\r\nColourHold: 1,2,3\r\nColourHold: 4,5,6\r\nWeird line\r\n'
    expect(serializeIni(parseIni(src))).toBe(src)
    const doc = parseIni(src)
    expect(getValue(maniaSection(doc, 4), 'ColourHold')).toBe('4,5,6')
  })
})

describe.skipIf(!all.length)('real skins', () => {
  const skins = all.map((p) => ({ p, buf: readFileSync(p) }))
  it('load, round-trip ini, categorise, validate, mix', async () => {
    const loaded = []
    for (const { p, buf } of skins) {
      const s = await loadZip(buf, p)
      loaded.push(s)
      const raw = new TextDecoder().decode(s.files.get('skin.ini')!.data)
      expect(serializeIni(getIni(s)).replace(/\r?\n$/, '')).toBe(raw.replace(/\r?\n$/, ''))
      const g = groupByCategory(s)
      const issues = validate(s)
      console.log(`\n${s.name}: ${s.files.size} files, ${elementsOf(s).length} elements`)
      console.log('  categories', Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.length])))
      console.log('  issues', issues.map((i) => `${i.severity}: ${i.title}`).slice(0, 12))
    }
    const fd = loaded.find((s) => /FREEDOM/i.test(s.name))
    const noc = loaded.find((s) => /Chocomint/i.test(s.name))
    if (fd && noc) {
      const { skin, report } = buildMix(loaded, { name: 'FD + Chocomint', baseId: fd.id, sources: { mania: noc.id, cursor: noc.id }, overrides: [] })
      console.log('\nmix report', report)
      const doc = getIni(skin)
      const s4 = maniaSection(doc, 4)
      expect(s4).toBeTruthy()
      const issues = validate(skin).filter((i) => i.severity === 'error')
      console.log('mix errors', issues.map((i) => i.title))
      expect(resolveImage(skin, 'hitcircle')?.file).toBe(resolveImage(fd, 'hitcircle')?.file)
      expect(getValue(doc.sections.find((x) => x.name === 'General'), 'Name')).toBe('FD + Chocomint')
    }
  }, 120000)
})

describe('recolour', () => {
  class ID { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} }
  // @ts-expect-error node has no ImageData
  globalThis.ImageData = ID
  it('replaces red with teal, keeps white, turns dark-tinted pixels white', () => {
    const px = new Uint8ClampedArray([232, 46, 74, 255, 255, 255, 255, 255, 16, 0, 16, 255])
    const img = new ID(px, 3, 1) as unknown as ImageData
    const hue = recolour(img, { kind: 'hue', from: '#E82E4A', to: '#39C5BB', tolerance: 30, minSaturation: 0.1, matchTone: 1 })
    expect(Math.abs(hue.data[0] - 0x39)).toBeLessThan(6)
    expect(Math.abs(hue.data[1] - 0xc5)).toBeLessThan(6)
    expect([...hue.data.slice(4, 8)]).toEqual([255, 255, 255, 255])
    const dark = recolour(img, { kind: 'dark', to: '#FFFFFF', threshold: 48, softness: 0, keepShading: false })
    expect([...dark.data.slice(8, 11)]).toEqual([255, 255, 255])
  })
})

describe('demo map', () => {
  it('has every object type', () => {
    const bm = demoStd()
    const kinds = new Set(bm.objects.map((o) => o.kind))
    expect(kinds).toEqual(new Set(['circle', 'slider', 'spinner']))
    expect(bm.objects.filter((o) => o.slider && o.slider.length > 100).length).toBeGreaterThanOrEqual(3)
    const m = demoMania(7)
    expect(m.some((o) => o.kind === 'hold')).toBe(true)
    expect(new Set(m.map((o) => o.column)).size).toBe(7)
    const c = toCatch(bm)
    expect(new Set(c.map((o) => o.kind))).toEqual(new Set(['fruit', 'droplet', 'tiny', 'banana']))
    expect(toMania(bm, 4).every((o) => (o.column ?? -1) >= 0 && (o.column ?? 9) < 4)).toBe(true)
  })
})

describe('preview play', () => {
  it('mixes in every result, breaks combo on a miss, and can be perfect', () => {
    const bm = demoStd()
    const mixed = playOf(bm, true)
    expect(new Set(mixed.judged.map((j) => j.result))).toEqual(new Set(['great', 'ok', 'meh', 'miss']))
    expect(mixed.judged.map((j) => j.time)).toEqual(mixed.judged.map((j) => j.time).sort((a, b) => a - b))
    expect(mixed.dropped.size).toBeGreaterThan(0)
    expect(mixed.combo.some((c) => c.broke && c.value === 0)).toBe(true)
    expect(mixed.totals.at(-1)!.accuracy).toBeLessThan(1)

    const perfect = playOf(bm, false)
    expect(perfect.combo.at(-1)!.value).toBe(perfect.fullCombo)
    expect(perfect.fullCombo).toBe(mixed.fullCombo)
    expect(perfect.totals.at(-1)).toMatchObject({ accuracy: 1, health: 1 })

    expect(new Set(maniaResults(demoMania(4)).values()).size).toBe(6)
  })
})
