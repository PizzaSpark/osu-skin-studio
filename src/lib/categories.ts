import { getValue, getSection, maniaSections, type IniDoc } from './ini'
import { isManiaImageKey } from './mania'
import { basename, elementName, getIni, isAudio, isImage, keyOf, type Skin, type SkinFile } from './skin'

export type CategoryId =
  | 'interface'
  | 'gameplay'
  | 'cursor'
  | 'numbers'
  | 'hitsounds'
  | 'menusounds'
  | 'mania'
  | 'catch'
  | 'taiko'
  | 'other'

export interface Category {
  id: CategoryId
  label: string
  description: string
  /** Element names to show as the thumbnail strip in the mixer. */
  showcase: string[]
}

export const CATEGORIES: Category[] = [
  {
    id: 'interface',
    label: 'Interface',
    description: 'Menus, song select, HUD, health bar, score screen, pause & fail screens',
    showcase: ['menu-back', 'scorebar-bg', 'ranking-panel', 'selection-mode', 'pause-continue'],
  },
  {
    id: 'gameplay',
    label: 'osu! gameplay',
    description: 'Hit circles, approach circles, sliders, spinners, follow points, judgements',
    showcase: ['hitcircle', 'hitcircleoverlay', 'approachcircle', 'sliderb0', 'spinner-circle', 'hit300'],
  },
  {
    id: 'cursor',
    label: 'Cursor',
    description: 'Cursor, cursor middle, trail and smoke',
    showcase: ['cursor', 'cursormiddle', 'cursortrail'],
  },
  {
    id: 'hitsounds',
    label: 'Hitsounds',
    description: 'normal/soft/drum hit, whistle, finish, clap, slider and spinner sounds',
    showcase: [],
  },
  {
    id: 'menusounds',
    label: 'Menu & other sounds',
    description: 'Menu clicks, applause, combo break, fail, countdown and other non-hit sounds',
    showcase: [],
  },
  {
    id: 'numbers',
    label: 'Numbers & fonts',
    description: 'Hit circle numbers, score and combo digits ([Fonts])',
    showcase: ['default-1', 'default-2', 'score-1', 'score-x'],
  },
  {
    id: 'mania',
    label: 'osu!mania',
    description: 'All [Mania] sections plus every note, key, stage and lighting image they use',
    showcase: ['mania-note1', 'mania-key1', 'mania-stage-left'],
  },
  {
    id: 'catch',
    label: 'osu!catch',
    description: 'Fruits, droplets, bananas and the catcher ([CatchTheBeat])',
    showcase: ['fruit-apple', 'fruit-drop', 'fruit-catcher-idle', 'fruit-ryuuta'],
  },
  {
    id: 'taiko',
    label: 'osu!taiko',
    description: 'Drum, notes, taiko bar and pippidon',
    showcase: ['taikohitcircle', 'taiko-bar-left', 'pippidonidle'],
  },
  {
    id: 'other',
    label: 'Everything else',
    description: 'Files that are not part of a category above (extras, alt elements, unused files)',
    showcase: [],
  },
]

export const CATEGORY_BY_ID = Object.fromEntries(CATEGORIES.map((c) => [c.id, c])) as Record<CategoryId, Category>

const HITSOUND_RE = /^(normal|soft|drum|taiko-normal|taiko-soft|taiko-drum)-(hit(normal|whistle|finish|clap)|slider(slide|whistle|tick))\d*$/
const GAMEPLAY_RE =
  /^(hitcircle|hitcircleoverlay|hitcircleselect|approachcircle|sliderstartcircle|sliderstartcircleoverlay|sliderendcircle|sliderendcircleoverlay|sliderb|sliderb-nd|sliderb-spec|sliderfollowcircle|sliderscorepoint|sliderpoint10|sliderpoint30|reversearrow|followpoint|spinner-|hit0|hit50|hit100|hit100k|hit300|hit300g|hit300k|lighting|particle|star2|comboburst|play-unranked|play-warningarrow|arrow-)/
const CURSOR_RE = /^(cursor|cursormiddle|cursortrail|cursor-smoke|cursor-ripple)/
const CATCH_RE = /^(fruit-|lighting-catch|scorebar-catch)/
const TAIKO_RE = /^(taiko|pippidon|lane-|approachcircle-taiko|taikobigcircle|taikohitcircle)/
const INTERFACE_RE =
  /^(menu-|button-|selection-|mode-|options-|play-skip|pause-|fail-background|ranking-|scorebar-|score-|scoreentry-|inputoverlay-|section-|count\d|go$|ready$|welcome_text|star$|masking-border|multi-skipped|songselect|play-warning|arrow-pause|arrow-warning|ranked|approved|loved|qualified|editor-)/

/** Prefixes from [Fonts] (lower case, may include folders). */
export function fontPrefixes(doc: IniDoc): string[] {
  const f = getSection(doc, 'Fonts')
  const out = [
    getValue(f, 'HitCirclePrefix')?.trim() || 'default',
    getValue(f, 'ScorePrefix')?.trim() || 'score',
    getValue(f, 'ComboPrefix')?.trim() || 'score',
  ]
  return [...new Set(out.map((p) => keyOf(p)))]
}

/** Lower-case element names referenced by any [Mania] section. */
export function maniaReferencedNames(doc: IniDoc): Set<string> {
  const out = new Set<string>()
  for (const s of maniaSections(doc))
    for (const l of s.lines)
      if (l.kind === 'kv' && isManiaImageKey(l.key) && l.value.trim()) out.add(keyOf(l.value.trim()).replace(/\.(png|jpe?g)$/, ''))
  return out
}

export interface Categoriser {
  of(file: SkinFile): CategoryId
}

/** Element name with animation frame suffix removed ("sliderb3" stays — lazer frames are sliderb0..n). */
function stem(name: string) {
  return name.replace(/-\d+$/, '')
}

export function categoriser(skin: Skin): Categoriser {
  const doc = getIni(skin)
  const fonts = fontPrefixes(doc)
  const maniaRefs = maniaReferencedNames(doc)
  return {
    of(file) {
      const p = keyOf(file.path)
      if (p === 'skin.ini') return 'other'
      const el = elementName(p)
      const base = basename(el)
      if (isAudio(p)) {
        if (HITSOUND_RE.test(base)) return 'hitsounds'
        if (/^(nightcore-|spinnerspin|spinnerbonus|taiko-)/.test(base)) return 'hitsounds'
        return 'menusounds'
      }
      if (!isImage(p)) return 'other'
      if (maniaRefs.has(el) || maniaRefs.has(stem(el)) || base.startsWith('mania-') || /^lighting[nl](-\d+)?$/.test(base))
        return 'mania'
      for (const fp of fonts) {
        if (el.startsWith(fp + '-')) return 'numbers'
      }
      if (/^(default|score|combo)-(\d|comma|dot|percent|x)$/.test(base)) return 'numbers'
      if (CATCH_RE.test(base)) return 'catch'
      if (TAIKO_RE.test(base)) return 'taiko'
      if (CURSOR_RE.test(base)) return 'cursor'
      if (el.includes('/')) return 'other' // anything else inside folders: extras / alts
      if (GAMEPLAY_RE.test(base)) return 'gameplay'
      if (INTERFACE_RE.test(base)) return 'interface'
      return 'other'
    },
  }
}

export function groupByCategory(skin: Skin): Record<CategoryId, SkinFile[]> {
  const c = categoriser(skin)
  const out = Object.fromEntries(CATEGORIES.map((x) => [x.id, [] as SkinFile[]])) as Record<CategoryId, SkinFile[]>
  for (const f of skin.files.values()) {
    if (keyOf(f.path) === 'skin.ini') continue
    out[c.of(f)].push(f)
  }
  for (const k of Object.keys(out) as CategoryId[]) out[k].sort((a, b) => a.path.localeCompare(b.path))
  return out
}

/** skin.ini settings that travel with each category when mixing. */
export const INI_KEYS: Partial<Record<CategoryId, { section: string; keys: RegExp }[]>> = {
  gameplay: [
    { section: 'General', keys: /^(SliderBallFlip|SliderBallFrames|SliderStyle|AllowSliderBallTint|HitCircleOverlayAboveNumber|HitCircleOverlayAboveNumer|SpinnerFadePlayfield|SpinnerNoBlink|SpinnerFrequencyModulate|AnimationFramerate|ComboBurstRandom|LayeredHitSounds)$/i },
    { section: 'Colours', keys: /^(Combo\d|SliderBorder|SliderTrackOverride|SliderBall|SpinnerBackground|StarBreakAdditive)$/i },
  ],
  cursor: [{ section: 'General', keys: /^(CursorCentre|CursorExpand|CursorRotate|CursorTrailRotate)$/i }],
  numbers: [{ section: 'Fonts', keys: /^(HitCirclePrefix|HitCircleOverlap|ScorePrefix|ScoreOverlap|ComboPrefix|ComboOverlap)$/i }],
  interface: [
    { section: 'Colours', keys: /^(InputOverlayText|MenuGlow|SongSelectActiveText|SongSelectInactiveText)$/i },
    { section: 'General', keys: /^(CustomComboBurstSounds)$/i },
  ],
  catch: [{ section: 'Colours', keys: /^(HyperDash|HyperDashFruit|HyperDashAfterImage)$/i }],
}
