import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Pipette, Wand2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { dominantColours, recolour, toImageData, type RecolourOp, type RecolourOptions, DEFAULT_OPTIONS } from '@/lib/image'
import { recolourFiles } from '@/lib/edits'
import { isImage, type SkinFile } from '@/lib/skin'
import { useActive, useStore } from '@/lib/store'
import { ColourField, Swatches } from './ColourField'

type Kind = RecolourOp['kind']

export interface RecolourState {
  kind: Kind
  from: string
  to: string
  tolerance: number
  minSaturation: number
  matchTone: number
  threshold: number
  softness: number
  keepShading: boolean
  amount: number
  hue: number
  saturation: number
  brightness: number
  opts: RecolourOptions
}

export const DEFAULT_RECOLOUR: RecolourState = {
  kind: 'hue',
  from: '#E82E4A',
  to: '#39C5BB',
  tolerance: 35,
  minSaturation: 0.18,
  matchTone: 0.6,
  threshold: 48,
  softness: 40,
  keepShading: true,
  amount: 1,
  hue: 0,
  saturation: 1,
  brightness: 1,
  opts: DEFAULT_OPTIONS,
}

export function opFromState(s: RecolourState, to = s.to): RecolourOp {
  switch (s.kind) {
    case 'hue':
      return { kind: 'hue', from: s.from, to, tolerance: s.tolerance, minSaturation: s.minSaturation, matchTone: s.matchTone }
    case 'dark':
      return { kind: 'dark', to, threshold: s.threshold, softness: s.softness, keepShading: s.keepShading }
    case 'colorize':
      return { kind: 'colorize', to, amount: s.amount }
    case 'tint':
      return { kind: 'tint', to }
    case 'adjust':
      return { kind: 'adjust', hue: s.hue, saturation: s.saturation, brightness: s.brightness }
  }
}

const KIND_HELP: Record<Kind, string> = {
  hue: 'Swap one colour family for another (e.g. Teto red → Miku teal). Greys, whites and other hues stay as they are.',
  dark: 'Turn black and near-black pixels into a colour. Dark tints like (16,0,16) count as black.',
  colorize: 'Recolour everything to one hue while keeping light and shade.',
  tint: 'Multiply by a colour, the way osu! tints hit circles with combo colours.',
  adjust: 'Shift hue, saturation and brightness of the whole image.',
}

/** Controls for a recolour op; shared by the recolour dialog and the column-colour dialog. */
export function RecolourControls({ s, set, swatchesFrom, hideTarget = false }: { s: RecolourState; set: (p: Partial<RecolourState>) => void; swatchesFrom?: string[]; hideTarget?: boolean }) {
  return (
    <div className="space-y-4">
      <Tabs value={s.kind} onValueChange={(v) => set({ kind: v as Kind })}>
        <TabsList className="w-full">
          <TabsTrigger value="hue">Replace</TabsTrigger>
          <TabsTrigger value="dark">Blacks</TabsTrigger>
          <TabsTrigger value="colorize">Colorize</TabsTrigger>
          <TabsTrigger value="tint">Tint</TabsTrigger>
          <TabsTrigger value="adjust">Adjust</TabsTrigger>
        </TabsList>
      </Tabs>
      <p className="text-xs text-muted-foreground">{KIND_HELP[s.kind]}</p>

      {s.kind === 'hue' && (
        <div className="space-y-2">
          <Label className="flex items-center gap-1.5">
            <Pipette className="size-3.5" /> Colour to replace
          </Label>
          <div className="flex flex-wrap items-center gap-2">
            <ColourField value={s.from} onChange={(from) => set({ from })} />
            {swatchesFrom && swatchesFrom.length > 0 && (
              <>
                <span className="text-xs text-muted-foreground">found in image:</span>
                {swatchesFrom.map((c) => (
                  <button key={c} title={c} onClick={() => set({ from: c })} className="size-6 rounded-md ring-1 ring-white/15 transition hover:scale-110" style={{ background: c }} />
                ))}
              </>
            )}
          </div>
        </div>
      )}

      {!hideTarget && s.kind !== 'adjust' && (
        <div className="space-y-2">
          <Label>New colour</Label>
          <ColourField value={s.to} onChange={(to) => set({ to })} />
          <Swatches onPick={(to) => set({ to })} />
        </div>
      )}

      {s.kind === 'hue' && (
        <>
          <SliderRow label="Hue range" value={s.tolerance} min={5} max={90} step={1} unit="°" onChange={(tolerance) => set({ tolerance })} />
          <SliderRow label="Ignore greys below saturation" value={Math.round(s.minSaturation * 100)} min={0} max={80} step={1} unit="%" onChange={(v) => set({ minSaturation: v / 100 })} />
          <SliderRow label="Match the new colour's tone" value={Math.round(s.matchTone * 100)} min={0} max={100} step={1} unit="%" onChange={(v) => set({ matchTone: v / 100 })} />
        </>
      )}
      {s.kind === 'dark' && (
        <>
          <SliderRow label="Counts as black up to" value={s.threshold} min={4} max={160} step={1} onChange={(threshold) => set({ threshold })} hint="Brightest channel value. 48 catches tints like (16,0,16)." />
          <SliderRow label="Soft edge" value={s.softness} min={0} max={120} step={1} onChange={(softness) => set({ softness })} />
          <div className="flex items-center justify-between">
            <Label htmlFor="keepShading">Keep shading</Label>
            <Switch id="keepShading" checked={s.keepShading} onCheckedChange={(keepShading) => set({ keepShading })} />
          </div>
        </>
      )}
      {s.kind === 'colorize' && <SliderRow label="Strength" value={Math.round(s.amount * 100)} min={0} max={100} step={1} unit="%" onChange={(v) => set({ amount: v / 100 })} />}
      {s.kind === 'adjust' && (
        <>
          <SliderRow label="Hue shift" value={s.hue} min={-180} max={180} step={1} unit="°" onChange={(hue) => set({ hue })} />
          <SliderRow label="Saturation" value={Math.round(s.saturation * 100)} min={0} max={200} step={1} unit="%" onChange={(v) => set({ saturation: v / 100 })} />
          <SliderRow label="Brightness" value={Math.round(s.brightness * 100)} min={0} max={200} step={1} unit="%" onChange={(v) => set({ brightness: v / 100 })} />
        </>
      )}

      <div className="rounded-lg border bg-muted/30 p-3">
        <div className="flex items-center justify-between">
          <Label htmlFor="keepWhites">Keep white outlines & shines</Label>
          <Switch id="keepWhites" checked={s.opts.keepWhites} onCheckedChange={(keepWhites) => set({ opts: { ...s.opts, keepWhites } })} />
        </div>
        {s.opts.keepWhites && (
          <div className="mt-3">
            <SliderRow label="White starts at" value={s.opts.whiteThreshold} min={150} max={255} step={1} onChange={(whiteThreshold) => set({ opts: { ...s.opts, whiteThreshold } })} />
          </div>
        )}
      </div>
    </div>
  )
}

export function SliderRow({ label, value, min, max, step, unit = '', onChange, hint }: { label: string; value: number; min: number; max: number; step: number; unit?: string; onChange: (v: number) => void; hint?: string }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-sm">
        <Label>{label}</Label>
        <span className="tabular-nums text-muted-foreground">
          {value}
          {unit}
        </span>
      </div>
      <Slider value={[value]} min={min} max={max} step={step} onValueChange={([v]) => onChange(v)} />
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  )
}

function CanvasImage({ img, className }: { img: ImageData | null; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c || !img) return
    c.width = img.width
    c.height = img.height
    c.getContext('2d')!.putImageData(img, 0, 0)
  }, [img])
  return <canvas ref={ref} className={className} />
}

export function RecolourDialog({ open, onOpenChange, files, title }: { open: boolean; onOpenChange: (o: boolean) => void; files: SkinFile[]; title: string }) {
  const skin = useActive()
  const update = useStore((st) => st.update)
  const [s, setS] = useState<RecolourState>(() => {
    try {
      return { ...DEFAULT_RECOLOUR, ...JSON.parse(localStorage.getItem('recolour') ?? '{}') }
    } catch {
      return DEFAULT_RECOLOUR
    }
  })
  const set = (p: Partial<RecolourState>) => setS((x) => ({ ...x, ...p }))
  useEffect(() => localStorage.setItem('recolour', JSON.stringify(s)), [s])

  const images = useMemo(() => files.filter((f) => isImage(f.path)), [files])
  const sample = images.find((f) => /@2x/i.test(f.path)) ?? images[0]
  const [src, setSrc] = useState<ImageData | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    setSrc(null)
    if (open && sample) toImageData(sample.data, sample.path).then(setSrc)
  }, [open, sample])
  const swatches = useMemo(() => (src ? dominantColours(src) : []), [src])
  const out = useMemo(() => (src ? recolour(src, opFromState(s), s.opts) : null), [src, s])

  async function apply() {
    if (!skin) return
    setBusy(true)
    try {
      const { skin: next, changed } = await recolourFiles(skin, images, opFromState(s), s.opts)
      update(next)
      toast.success(`Recoloured ${changed} image${changed === 1 ? '' : 's'}`, { description: 'Undo with Ctrl+Z.' })
      onOpenChange(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Wand2 className="size-4 text-primary" /> Recolour {title}
          </DialogTitle>
          <DialogDescription>
            Applies to {images.length} image file{images.length === 1 ? '' : 's'} (both 1x and @2x, every animation frame).
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-6 md:grid-cols-[1fr_320px]">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-muted-foreground">Before</div>
              <div className="checker grid aspect-square place-items-center rounded-lg p-3">{src ? <CanvasImage img={src} className="max-h-full max-w-full" /> : null}</div>
            </div>
            <ArrowRight className="size-5 text-muted-foreground" />
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-muted-foreground">After</div>
              <div className="checker grid aspect-square place-items-center rounded-lg p-3">{out ? <CanvasImage img={out} className="max-h-full max-w-full" /> : null}</div>
            </div>
          </div>
          <RecolourControls s={s} set={set} swatchesFrom={swatches} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setS(DEFAULT_RECOLOUR)}>
            Reset
          </Button>
          <Button onClick={apply} disabled={busy || !images.length}>
            {busy ? 'Recolouring…' : `Apply to ${images.length} file${images.length === 1 ? '' : 's'}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
