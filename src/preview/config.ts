import { getSection, getValue, parseColour } from '@/lib/ini'
import { getIni, type Skin } from '@/lib/skin'

export type RGB = [number, number, number]

export interface SkinConfig {
  combo: RGB[]
  sliderBorder: RGB
  sliderTrack?: RGB
  sliderBall?: RGB
  hitCirclePrefix: string
  hitCircleOverlap: number
  scorePrefix: string
  scoreOverlap: number
  comboPrefix: string
  comboOverlap: number
  overlayAboveNumber: boolean
  cursorRotate: boolean
  cursorCentre: boolean
  allowSliderBallTint: boolean
  sliderBallFlip: boolean
  animationFramerate: number
  hyperDash?: RGB
}

const DEFAULT_COMBO: RGB[] = [
  [255, 192, 0],
  [0, 202, 0],
  [18, 124, 255],
  [242, 24, 57],
]

export function skinConfig(skin: Skin | undefined): SkinConfig {
  const doc = skin ? getIni(skin) : undefined
  const g = doc && getSection(doc, 'General')
  const c = doc && getSection(doc, 'Colours')
  const f = doc && getSection(doc, 'Fonts')
  const combo: RGB[] = []
  for (let i = 1; i <= 8; i++) {
    const v = parseColour(getValue(c, `Combo${i}`))
    if (v) combo.push([v[0], v[1], v[2]])
  }
  const rgb = (k: string) => {
    const v = parseColour(getValue(c, k))
    return v ? ([v[0], v[1], v[2]] as RGB) : undefined
  }
  const flag = (k: string, d: boolean) => {
    const v = getValue(g, k)?.trim()
    return v === undefined ? d : v === '1' || v.toLowerCase() === 'true'
  }
  const num = (sec: typeof f, k: string, d: number) => {
    const v = parseFloat(getValue(sec, k) ?? '')
    return Number.isNaN(v) ? d : v
  }
  return {
    combo: combo.length ? combo : DEFAULT_COMBO,
    sliderBorder: rgb('SliderBorder') ?? [255, 255, 255],
    sliderTrack: rgb('SliderTrackOverride'),
    sliderBall: rgb('SliderBall'),
    hitCirclePrefix: getValue(f, 'HitCirclePrefix')?.trim() || 'default',
    hitCircleOverlap: num(f, 'HitCircleOverlap', -2),
    scorePrefix: getValue(f, 'ScorePrefix')?.trim() || 'score',
    scoreOverlap: num(f, 'ScoreOverlap', 0),
    comboPrefix: getValue(f, 'ComboPrefix')?.trim() || 'score',
    comboOverlap: num(f, 'ComboOverlap', 0),
    overlayAboveNumber: flag('HitCircleOverlayAboveNumber', flag('HitCircleOverlayAboveNumer', true)),
    cursorRotate: flag('CursorRotate', true),
    cursorCentre: flag('CursorCentre', true),
    allowSliderBallTint: flag('AllowSliderBallTint', false),
    sliderBallFlip: flag('SliderBallFlip', true),
    animationFramerate: num(g, 'AnimationFramerate', -1),
    hyperDash: rgb('HyperDash'),
  }
}
