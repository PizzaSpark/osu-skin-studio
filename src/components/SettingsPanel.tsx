import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Check, Columns3, Minus, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { deleteKey, ensureSection, formatColour, getSection, getValue, maniaSection, parseColour, parseIni, serializeIni, setValue, type IniDoc, type IniSection } from '@/lib/ini'
import { columnType, maniaKeyCounts, partChain, partIniKey, PART_LABEL, type ManiaPart } from '@/lib/mania'
import { editIni, getIni, resolveImage, withIni, type Skin } from '@/lib/skin'
import { rgbToHex, hexToRgb } from '@/lib/image'
import { useActive, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { ElementThumb } from './Thumb'
import { ColumnColoursDialog } from './ColumnColoursDialog'
import { SliderRow } from './RecolourDialog'

function useIni() {
  const skin = useActive()!
  const update = useStore((s) => s.update)
  const doc = getIni(skin)
  const edit = (fn: (d: IniDoc) => void) => update(editIni(skin, fn))
  const set = (section: string, key: string, value: string | undefined) =>
    edit((d) => {
      const s = ensureSection(d, section)
      if (value === undefined || value === '') deleteKey(s, key)
      else setValue(s, key, value)
    })
  return { skin, doc, edit, set }
}

export function SettingsPanel() {
  const skin = useActive()
  if (!skin) return null
  if (skin.kind === 'pack')
    return <div className="p-8 text-center text-sm text-muted-foreground">Asset packs have no skin.ini. Mix them into a skin with the Mixer, or use the Assets tab to swap elements.</div>
  return (
    <Tabs defaultValue="general" className="flex h-full min-h-0 flex-col">
      <TabsList>
        <TabsTrigger value="general">General</TabsTrigger>
        <TabsTrigger value="colours">Colours</TabsTrigger>
        <TabsTrigger value="fonts">Fonts</TabsTrigger>
        <TabsTrigger value="mania">Mania</TabsTrigger>
        <TabsTrigger value="raw">skin.ini</TabsTrigger>
      </TabsList>
      <ScrollArea className="mt-3 min-h-0 flex-1">
        <div className="pb-6 pr-3">
          <TabsContent value="general">
            <General />
          </TabsContent>
          <TabsContent value="colours">
            <Colours />
          </TabsContent>
          <TabsContent value="fonts">
            <Fonts />
          </TabsContent>
          <TabsContent value="mania">
            <Mania />
          </TabsContent>
          <TabsContent value="raw">
            <Raw />
          </TabsContent>
        </div>
      </ScrollArea>
    </Tabs>
  )
}

// ---------- shared fields ----------

function TextField({ label, value, onCommit, placeholder, className }: { label: string; value: string; onCommit: (v: string) => void; placeholder?: string; className?: string }) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label>{label}</Label>
      <Input value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onCommit(v)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
    </div>
  )
}

function NumberField({ label, value, onCommit, step = 1, className }: { label: string; value: string; onCommit: (v: string) => void; step?: number; className?: string }) {
  return <TextField label={label} value={value} onCommit={(v) => onCommit(v.trim() === '' ? '' : String(parseFloat(v) || 0))} className={className} placeholder={step ? 'default' : ''} />
}

function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="flex items-center justify-between gap-4 rounded-lg bg-muted/30 px-3 py-2.5">
      <span>
        <span className="text-sm">{label}</span>
        {hint && <span className="block text-[11px] text-muted-foreground">{hint}</span>}
      </span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  )
}

function ColourRow({ label, value, onChange, alpha = false, optional = false }: { label: string; value?: string; onChange: (v: string | undefined) => void; alpha?: boolean; optional?: boolean }) {
  const c = parseColour(value)
  const hex = c ? rgbToHex([c[0], c[1], c[2]]) : '#ffffff'
  return (
    <div className="flex items-center gap-3 rounded-lg bg-muted/30 px-3 py-2">
      <label className={cn('relative size-8 shrink-0 cursor-pointer overflow-hidden rounded-md ring-1 ring-white/15', !c && 'checker')} style={c ? { background: `rgba(${c[0]},${c[1]},${c[2]},${c[3] / 255})` } : undefined}>
        <input
          type="color"
          value={hex}
          className="absolute inset-0 opacity-0"
          onChange={(e) => {
            const [r, g, b] = hexToRgb(e.target.value)
            onChange(formatColour(alpha ? [r, g, b, c?.[3] ?? 255] : [r, g, b], alpha))
          }}
          aria-label={label}
        />
      </label>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm">{label}</div>
        <div className="font-mono text-[11px] text-muted-foreground">{value ?? 'not set'}</div>
      </div>
      {alpha && c && (
        <div className="w-24">
          <SliderRowMini value={c[3]} onChange={(a) => onChange(formatColour([c[0], c[1], c[2], a], true))} />
        </div>
      )}
      {optional && value !== undefined && (
        <Button size="icon-xs" variant="ghost" onClick={() => onChange(undefined)} aria-label={`Unset ${label}`}>
          <Minus />
        </Button>
      )}
    </div>
  )
}

function SliderRowMini({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
      α
      <input type="range" min={0} max={255} value={value} onChange={(e) => onChange(parseInt(e.target.value, 10))} className="w-full accent-[var(--primary)]" aria-label="Alpha" />
    </div>
  )
}

// ---------- tabs ----------

const VERSIONS = ['1.0', '2.0', '2.1', '2.2', '2.3', '2.4', '2.5', '2.7', 'latest']

function General() {
  const { doc, set } = useIni()
  const g = getSection(doc, 'General')
  const v = (k: string) => getValue(g, k) ?? ''
  const flag = (k: string, d: boolean) => {
    const x = getValue(g, k)?.trim()
    return x === undefined ? d : x === '1'
  }
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Skin</CardTitle>
          <CardDescription>What lazer shows in the skin list.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <TextField label="Name" value={v('Name')} onCommit={(x) => set('General', 'Name', x)} />
          <TextField label="Author" value={v('Author')} onCommit={(x) => set('General', 'Author', x)} />
          <div className="space-y-1.5">
            <Label>Version</Label>
            <Select value={v('Version') || undefined} onValueChange={(x) => set('General', 'Version', x)}>
              <SelectTrigger className="w-40">
                <SelectValue placeholder="not set (1.0)" />
              </SelectTrigger>
              <SelectContent>
                {[...new Set([...VERSIONS, v('Version')].filter(Boolean))].map((x) => (
                  <SelectItem key={x} value={x}>
                    {x}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground">Legacy mania only renders in lazer when a Version is set.</p>
          </div>
          <NumberField label="AnimationFramerate (-1 = auto)" value={v('AnimationFramerate')} onCommit={(x) => set('General', 'AnimationFramerate', x)} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Behaviour</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <Toggle label="Cursor centred" checked={flag('CursorCentre', true)} onChange={(c) => set('General', 'CursorCentre', c ? '1' : '0')} />
          <Toggle label="Cursor expands on click" checked={flag('CursorExpand', true)} onChange={(c) => set('General', 'CursorExpand', c ? '1' : '0')} />
          <Toggle label="Cursor rotates" checked={flag('CursorRotate', true)} onChange={(c) => set('General', 'CursorRotate', c ? '1' : '0')} />
          <Toggle label="Hit circle overlay above number" checked={flag('HitCircleOverlayAboveNumber', true)} onChange={(c) => set('General', 'HitCircleOverlayAboveNumber', c ? '1' : '0')} />
          <Toggle label="Slider ball flips on reverse" checked={flag('SliderBallFlip', true)} onChange={(c) => set('General', 'SliderBallFlip', c ? '1' : '0')} />
          <Toggle label="Tint slider ball with combo colour" checked={flag('AllowSliderBallTint', false)} onChange={(c) => set('General', 'AllowSliderBallTint', c ? '1' : '0')} />
          <Toggle label="Spinner dims the playfield" checked={flag('SpinnerFadePlayfield', false)} onChange={(c) => set('General', 'SpinnerFadePlayfield', c ? '1' : '0')} />
          <Toggle label="Layered hitsounds" checked={flag('LayeredHitSounds', true)} onChange={(c) => set('General', 'LayeredHitSounds', c ? '1' : '0')} />
        </CardContent>
      </Card>
    </div>
  )
}

function Colours() {
  const { doc, set, edit } = useIni()
  const c = getSection(doc, 'Colours')
  const combos = Array.from({ length: 8 }, (_, i) => getValue(c, `Combo${i + 1}`)).filter((x) => x !== undefined) as string[]
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Combo colours</CardTitle>
          <CardDescription>Tint hit circles, sliders, approach circles and catch fruits.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {combos.map((v, i) => (
            <ColourRow key={i} label={`Combo${i + 1}`} value={v} onChange={(x) => set('Colours', `Combo${i + 1}`, x)} />
          ))}
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={combos.length >= 8} onClick={() => set('Colours', `Combo${combos.length + 1}`, '255,255,255')}>
              <Plus /> Add
            </Button>
            <Button size="sm" variant="outline" disabled={!combos.length} onClick={() => edit((d) => deleteKey(ensureSection(d, 'Colours'), `Combo${combos.length}`))}>
              <Minus /> Remove last
            </Button>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Sliders & interface</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <ColourRow label="SliderBorder" value={getValue(c, 'SliderBorder')} onChange={(x) => set('Colours', 'SliderBorder', x)} optional />
          <ColourRow label="SliderTrackOverride" value={getValue(c, 'SliderTrackOverride')} onChange={(x) => set('Colours', 'SliderTrackOverride', x)} optional />
          <ColourRow label="SliderBall" value={getValue(c, 'SliderBall')} onChange={(x) => set('Colours', 'SliderBall', x)} optional />
          <ColourRow label="SpinnerBackground" value={getValue(c, 'SpinnerBackground')} onChange={(x) => set('Colours', 'SpinnerBackground', x)} optional />
          <ColourRow label="MenuGlow" value={getValue(c, 'MenuGlow')} onChange={(x) => set('Colours', 'MenuGlow', x)} optional />
          <ColourRow label="InputOverlayText" value={getValue(c, 'InputOverlayText')} onChange={(x) => set('Colours', 'InputOverlayText', x)} optional />
          <ColourRow label="SongSelectActiveText" value={getValue(c, 'SongSelectActiveText')} onChange={(x) => set('Colours', 'SongSelectActiveText', x)} optional />
          <ColourRow label="SongSelectInactiveText" value={getValue(c, 'SongSelectInactiveText')} onChange={(x) => set('Colours', 'SongSelectInactiveText', x)} optional />
          <ColourRow label="HyperDash (catch)" value={getValue(c, 'HyperDash')} onChange={(x) => set('Colours', 'HyperDash', x)} optional />
        </CardContent>
      </Card>
    </div>
  )
}

function DigitStrip({ skin, prefix }: { skin: Skin; prefix: string }) {
  return (
    <div className="flex gap-1 rounded-lg bg-black/30 p-2">
      {[...'0123456789'].map((d) => (
        <ElementThumb key={d} skin={skin} name={`${prefix}-${d}`} className="h-9 flex-1" />
      ))}
    </div>
  )
}

function Fonts() {
  const { skin, doc, set } = useIni()
  const f = getSection(doc, 'Fonts')
  const rows: [string, string, string][] = [
    ['HitCirclePrefix', 'HitCircleOverlap', 'default'],
    ['ScorePrefix', 'ScoreOverlap', 'score'],
    ['ComboPrefix', 'ComboOverlap', 'score'],
  ]
  return (
    <div className="space-y-4">
      {rows.map(([p, o, d]) => {
        const prefix = getValue(f, p)?.trim() || d
        return (
          <Card key={p}>
            <CardContent className="space-y-3 pt-6">
              <div className="grid grid-cols-[1fr_140px] gap-3">
                <TextField label={p} value={getValue(f, p) ?? ''} placeholder={d} onCommit={(x) => set('Fonts', p, x)} />
                <NumberField label={o} value={getValue(f, o) ?? ''} onCommit={(x) => set('Fonts', o, x)} />
              </div>
              <DigitStrip skin={skin} prefix={prefix} />
            </CardContent>
          </Card>
        )
      })}
    </div>
  )
}

const PARTS: ManiaPart[] = ['key', 'keyD', 'note', 'head', 'body', 'tail']

function Mania() {
  const { skin, doc, edit } = useIni()
  const counts = maniaKeyCounts(skin)
  const [keys, setKeys] = useState(counts[0] ?? 4)
  const [colDialog, setColDialog] = useState(false)
  const section = maniaSection(doc, keys)
  const g = (k: string) => getValue(section, k) ?? ''
  const setM = (key: string, value: string | undefined) =>
    edit((d) => {
      let s = maniaSection(d, keys)
      if (!s) {
        s = { name: 'Mania', header: '[Mania]', lines: [] }
        setValue(s, 'Keys', String(keys))
        d.sections.push(s)
      }
      if (value === undefined || value === '') deleteKey(s, key)
      else setValue(s, key, value)
    })

  const widths = useMemo(() => {
    const p = g('ColumnWidth').split(',').map((x) => parseFloat(x))
    return Array.from({ length: keys }, (_, i) => (Number.isFinite(p[i]) ? p[i] : Number.isFinite(p[p.length - 1]) ? p[p.length - 1] : 30))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, keys])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {Array.from({ length: 10 }, (_, i) => i + 1).map((k) => (
          <button
            key={k}
            onClick={() => setKeys(k)}
            className={cn(
              'h-8 min-w-10 rounded-full px-3 text-sm font-semibold ring-1 ring-white/10 transition',
              k === keys ? 'bg-primary text-primary-foreground' : counts.includes(k) ? 'bg-muted text-foreground hover:bg-accent' : 'bg-transparent text-muted-foreground hover:bg-muted',
            )}
          >
            {k}K
          </button>
        ))}
        <Button size="sm" variant="outline" className="ml-auto" onClick={() => setColDialog(true)}>
          <Columns3 /> Per-column colours…
        </Button>
      </div>

      {!section ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <p className="text-sm text-muted-foreground">No [Mania] section for {keys}K. lazer uses the defaults (mania-note1, mania-key1…).</p>
            <Button onClick={() => setM('ColumnWidth', Array(keys).fill(30).join(','))}>
              <Plus /> Add a {keys}K section
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Layout</CardTitle>
              <CardDescription>Positions use stable's 480-pixel-tall coordinate space. Watch the preview while you drag.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <SliderRow label="HitPosition" value={parseFloat(g('HitPosition')) || 402} min={240} max={480} step={1} onChange={(v) => setM('HitPosition', String(v))} hint="Where notes are hit, from the top." />
              <SliderRow label="LightPosition" value={parseFloat(g('LightPosition')) || 413} min={240} max={480} step={1} onChange={(v) => setM('LightPosition', String(v))} />
              <SliderRow label="ScorePosition (judgements)" value={parseFloat(g('ScorePosition')) || 325} min={0} max={480} step={1} onChange={(v) => setM('ScorePosition', String(v))} />
              <SliderRow label="ComboPosition" value={parseFloat(g('ComboPosition')) || 111} min={0} max={480} step={1} onChange={(v) => setM('ComboPosition', String(v))} />
              <div>
                <Label className="mb-2 block">ColumnWidth</Label>
                <div className="flex flex-wrap gap-2">
                  {widths.map((w, i) => (
                    <Input
                      key={i}
                      type="number"
                      value={w}
                      className="h-8 w-16 text-center"
                      onChange={(e) => {
                        const n = [...widths]
                        n[i] = parseFloat(e.target.value) || 0
                        setM('ColumnWidth', n.join(','))
                      }}
                      aria-label={`Column ${i + 1} width`}
                    />
                  ))}
                  <Button size="sm" variant="ghost" onClick={() => setM('ColumnWidth', Array(keys).fill(widths[0]).join(','))}>
                    Make all like column 1
                  </Button>
                </div>
              </div>
              <TextField label="ColumnSpacing (comma separated)" value={g('ColumnSpacing')} onCommit={(x) => setM('ColumnSpacing', x)} />
              <TextField label="WidthForNoteHeightScale" value={g('WidthForNoteHeightScale')} onCommit={(x) => setM('WidthForNoteHeightScale', x)} />
              <div className="grid gap-2 sm:grid-cols-2">
                <Toggle label="Judgement line" checked={g('JudgementLine').trim() !== '0'} onChange={(c) => setM('JudgementLine', c ? '1' : '0')} />
                <Toggle label="Keys under notes" checked={g('KeysUnderNotes').trim() === '1'} onChange={(c) => setM('KeysUnderNotes', c ? '1' : '0')} />
              </div>
              <div className="space-y-1.5">
                <Label>Hold body style</Label>
                <Select value={g('NoteBodyStyle') || '1'} onValueChange={(v) => setM('NoteBodyStyle', v)}>
                  <SelectTrigger className="w-56">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0">Stretch</SelectItem>
                    <SelectItem value="1">Repeat from top</SelectItem>
                    <SelectItem value="2">Repeat from bottom</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Column colours</CardTitle>
              <CardDescription>Colour = column background, ColourLight = key-press light.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-2 sm:grid-cols-2">
              {Array.from({ length: keys }, (_, i) => (
                <div key={i} className="space-y-2">
                  <ColourRow label={`Colour${i + 1}`} value={getValue(section, `Colour${i + 1}`)} onChange={(x) => setM(`Colour${i + 1}`, x)} alpha optional />
                  <ColourRow label={`ColourLight${i + 1}`} value={getValue(section, `ColourLight${i + 1}`)} onChange={(x) => setM(`ColourLight${i + 1}`, x)} optional />
                </div>
              ))}
              <ColourRow label="ColourColumnLine" value={getValue(section, 'ColourColumnLine')} onChange={(x) => setM('ColourColumnLine', x)} alpha optional />
              <ColourRow label="ColourJudgementLine" value={getValue(section, 'ColourJudgementLine')} onChange={(x) => setM('ColourJudgementLine', x)} alpha optional />
              <ColourRow label="ColourHold" value={getValue(section, 'ColourHold')} onChange={(x) => setM('ColourHold', x)} alpha optional />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Images per column</CardTitle>
              <CardDescription>Paths are relative to the skin root, without extension. Red means lazer will find nothing.</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-muted-foreground">
                    <th className="p-1 font-medium">Col</th>
                    {PARTS.map((p) => (
                      <th key={p} className="p-1 font-medium">
                        {PART_LABEL[p]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: keys }, (_, i) => (
                    <tr key={i} className="align-top">
                      <td className="p-1 pt-3 font-semibold">
                        {i + 1}
                        <div className="text-[10px] font-normal text-muted-foreground">{columnType(i, keys)}</div>
                      </td>
                      {PARTS.map((p) => (
                        <td key={p} className="p-1">
                          <ImageRef skin={skin} section={section} part={p} col={i} keys={keys} onCommit={(v) => setM(partIniKey(p, i), v)} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {['StageLeft', 'StageRight', 'StageHint', 'StageBottom', 'StageLight', 'LightingN', 'LightingL', 'WarningArrow', 'Hit300g'].map((k) => (
                  <StageRef key={k} skin={skin} label={k} value={g(k)} onCommit={(v) => setM(k, v)} />
                ))}
              </div>
            </CardContent>
          </Card>
        </>
      )}
      <ColumnColoursDialog open={colDialog} onOpenChange={setColDialog} initialKeys={keys} />
    </div>
  )
}

function ImageRef({ skin, section, part, col, keys, onCommit }: { skin: Skin; section: IniSection; part: ManiaPart; col: number; keys: number; onCommit: (v: string) => void }) {
  const explicit = getValue(section, partIniKey(part, col)) ?? ''
  const name = partChain(section, part, col, keys)[0]
  const found = !!(resolveImage(skin, name) || resolveImage(skin, `${name}-0`))
  const [v, setV] = useState(explicit)
  useEffect(() => setV(explicit), [explicit])
  return (
    <div className="w-32 space-y-1">
      <ElementThumb skin={skin} name={name} className={cn('h-12 w-full', !found && 'ring-1 ring-destructive')} />
      <Input
        value={v}
        placeholder={name}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => v !== explicit && onCommit(v)}
        className={cn('h-7 px-1.5 text-[11px]', !found && explicit && 'border-destructive text-destructive')}
        title={name}
      />
    </div>
  )
}

function StageRef({ skin, label, value, onCommit }: { skin: Skin; label: string; value: string; onCommit: (v: string) => void }) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  const missing = value && !value.startsWith('!') && !resolveImage(skin, value) && !resolveImage(skin, `${value}-0`)
  return (
    <div className="space-y-1">
      <Label className="flex items-center gap-1 text-xs">
        {label} {missing ? <AlertTriangle className="size-3 text-destructive" /> : value ? <Check className="size-3 text-emerald-400" /> : null}
      </Label>
      <Input value={v} placeholder="default" onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onCommit(v)} className={cn('h-8 text-xs', missing && 'border-destructive')} />
    </div>
  )
}

function Raw() {
  const skin = useActive()!
  const update = useStore((s) => s.update)
  const original = useMemo(() => serializeIni(getIni(skin)).replace(/^﻿/, ''), [skin])
  const [text, setText] = useState(original)
  useEffect(() => setText(original), [original])
  const dirty = text !== original
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">Edit skin.ini directly. Comments and unknown keys are kept as you write them.</p>
      <Textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} className="min-h-[60vh] font-mono text-xs leading-relaxed" />
      <div className="flex gap-2">
        <Button
          disabled={!dirty}
          onClick={() => {
            const prev = getIni(skin)
            const doc = parseIni(text)
            doc.bom = prev.bom
            doc.eol = prev.eol
            update(withIni(skin, doc))
            toast.success('skin.ini saved')
          }}
        >
          Save skin.ini
        </Button>
        <Button variant="outline" disabled={!dirty} onClick={() => setText(original)}>
          Discard
        </Button>
      </div>
    </div>
  )
}
