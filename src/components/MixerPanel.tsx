import { useEffect, useMemo, useState } from 'react'
import { Blend, ChevronDown, Plus, Sparkles, Trash2, Volume2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { CATEGORIES, groupByCategory, type CategoryId } from '@/lib/categories'
import { elementsOf } from '@/lib/elements'
import { buildMix, type MixRecipe } from '@/lib/mixer'
import { useStore } from '@/lib/store'
import type { Skin } from '@/lib/skin'
import { cn } from '@/lib/utils'
import { LazerNote } from './LazerNote'
import { ElementThumb, SkinCover, Thumb } from './Thumb'

const BASE = '__base__'

export function MixerPanel() {
  const library = useStore((s) => s.library)
  const activeId = useStore((s) => s.activeId)
  const setPreviewOverride = useStore((s) => s.setPreviewOverride)
  const skins = library.filter((s) => s.kind === 'skin')
  const [baseId, setBaseId] = useState<string>(() => (library.find((s) => s.id === activeId && s.kind === 'skin') ?? skins[0])?.id ?? '')
  const [name, setName] = useState('My mixed skin')
  const [sources, setSources] = useState<Partial<Record<CategoryId, string>>>({})
  const [overrides, setOverrides] = useState<MixRecipe['overrides']>([])
  const [advanced, setAdvanced] = useState(false)

  useEffect(() => {
    if (!library.find((s) => s.id === baseId)) setBaseId(skins[0]?.id ?? '')
  }, [library, baseId, skins])

  // How many files each skin has per category (to grey out empty choices)
  const perSkin = useMemo(() => {
    const m = new Map<string, Record<CategoryId, number>>()
    for (const s of library) {
      const g = groupByCategory(s)
      m.set(s.id, Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.length])) as Record<CategoryId, number>)
    }
    return m
  }, [library])

  const recipe: MixRecipe = { name, baseId, sources, overrides }
  const draft = useMemo(() => {
    if (!baseId) return null
    try {
      return buildMix(library, recipe)
    } catch {
      return null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library, baseId, name, sources, overrides])

  useEffect(() => {
    setPreviewOverride(draft?.skin ?? null)
  }, [draft, setPreviewOverride])
  useEffect(() => () => setPreviewOverride(null), [setPreviewOverride])

  if (library.length < 2)
    return (
      <div className="grid h-full place-items-center">
        <div className="max-w-md space-y-3 text-center">
          <Blend className="mx-auto size-10 text-primary" />
          <h3 className="text-lg font-semibold">Mix skins together</h3>
          <p className="text-sm text-muted-foreground">
            Import two or more skins (or loose asset files). Then pick the interface from one, gameplay from another, the cursor from a third, hitsounds from a fourth… and watch the result in the live preview.
          </p>
        </div>
      </div>
    )

  const changed = Object.values(sources).filter((v) => v && v !== baseId).length + overrides.length

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <LazerNote skin={library.find((s) => s.id === baseId)} context="mixer" />
      <Card className="py-4">
        <CardContent className="flex flex-wrap items-end gap-4">
          <div className="space-y-1.5">
            <Label>Start from</Label>
            <Select value={baseId} onValueChange={setBaseId}>
              <SelectTrigger className="w-64">
                <SelectValue placeholder="Pick a base skin" />
              </SelectTrigger>
              <SelectContent>
                {skins.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-48 flex-1 space-y-1.5">
            <Label htmlFor="mixname">New skin name</Label>
            <Input id="mixname" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <Button
            size="lg"
            disabled={!draft}
            onClick={() => {
              if (!draft) return
              useStore.getState().addSkins([draft.skin])
              useStore.getState().setTab('assets')
              toast.success(`Created “${draft.skin.name}”`, { description: draft.report.lines.slice(0, 4).join('\n') || 'Copy of the base skin.' })
            }}
          >
            <Sparkles /> Create mixed skin
          </Button>
        </CardContent>
      </Card>

      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-2 pb-4 pr-3">
          {CATEGORIES.map((c) => {
            const chosen = sources[c.id] ?? BASE
            const srcSkin = library.find((s) => s.id === (chosen === BASE ? baseId : chosen))
            return (
              <div key={c.id} className={cn('flex flex-wrap items-center gap-4 rounded-xl border bg-card p-3 transition', chosen !== BASE && 'border-primary/50 bg-primary/5')}>
                <div className="w-52 min-w-40 flex-1">
                  <div className="font-semibold">{c.label}</div>
                  <div className="text-xs leading-snug text-muted-foreground">{c.description}</div>
                </div>
                <div className="flex h-12 min-w-0 flex-[2] items-center gap-1.5 overflow-hidden">
                  {srcSkin ? <Showcase skin={srcSkin} category={c.id} names={c.showcase} /> : null}
                </div>
                <Select value={chosen} onValueChange={(v) => setSources((s) => ({ ...s, [c.id]: v === BASE ? undefined : v }))}>
                  <SelectTrigger className="w-60">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={BASE}>From the base skin</SelectItem>
                    {library
                      .filter((s) => s.id !== baseId)
                      .map((s) => {
                        const n = perSkin.get(s.id)?.[c.id] ?? 0
                        return (
                          <SelectItem key={s.id} value={s.id} disabled={!n && c.id !== 'mania' && c.id !== 'numbers'}>
                            <span className="truncate">{s.name}</span>
                            <span className="ml-auto pl-2 text-xs text-muted-foreground">{n}</span>
                          </SelectItem>
                        )
                      })}
                  </SelectContent>
                </Select>
              </div>
            )
          })}

          <button onClick={() => setAdvanced((a) => !a)} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-muted-foreground transition hover:bg-muted/40 hover:text-foreground">
            <ChevronDown className={cn('size-4 transition', advanced && 'rotate-180')} /> Advanced: take single elements from any skin
            {overrides.length > 0 && <span className="rounded-full bg-primary px-2 text-xs text-primary-foreground">{overrides.length}</span>}
          </button>
          {advanced && <Overrides library={library} overrides={overrides} setOverrides={setOverrides} />}

          {draft && (changed > 0 || draft.report.relocated.length > 0) && (
            <Alert>
              <Blend />
              <AlertTitle>What the mix will contain</AlertTitle>
              <AlertDescription>
                <ul className="list-disc space-y-0.5 pl-4">
                  {draft.report.lines.map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}
        </div>
      </ScrollArea>
    </div>
  )
}

function Showcase({ skin, category, names }: { skin: Skin; category: CategoryId; names: string[] }) {
  const els = useMemo(() => elementsOf(skin).filter((e) => e.category === category), [skin, category])
  if (!els.length) return <span className="text-xs text-muted-foreground">nothing in this skin</span>
  if (els[0].audio)
    return (
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Volume2 className="size-4" /> {els.length} sounds
      </span>
    )
  const picks = names.filter((n) => els.some((e) => e.name === n || e.name.startsWith(n + '-'))).slice(0, 5)
  const extra = els.filter((e) => !picks.includes(e.name)).slice(0, Math.max(0, 6 - picks.length))
  return (
    <>
      {picks.map((n) => (
        <ElementThumb key={n} skin={skin} name={n} className="size-12 shrink-0" />
      ))}
      {extra.map((e) => (
        <Thumb key={e.name} file={e.cover} className="size-12 shrink-0" />
      ))}
      <span className="shrink-0 pl-1 text-xs text-muted-foreground">{els.length}</span>
    </>
  )
}

function Overrides({ library, overrides, setOverrides }: { library: Skin[]; overrides: MixRecipe['overrides']; setOverrides: (o: MixRecipe['overrides']) => void }) {
  const [q, setQ] = useState('')
  const hits = useMemo(() => {
    const qq = q.trim().toLowerCase()
    if (qq.length < 2) return []
    const out: { skin: Skin; name: string; label: string; cover: ReturnType<typeof elementsOf>[number]['cover'] }[] = []
    for (const s of library) for (const e of elementsOf(s)) if (e.name.includes(qq)) out.push({ skin: s, name: e.name.replace(/-?\{n\}$/, ''), label: e.label, cover: e.cover })
    return out.slice(0, 60)
  }, [q, library])
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Single elements</CardTitle>
        <CardDescription>Search an element (e.g. “hitcircle”, “cursor”, “sliderb”) and click the version you want. Applied after the categories above.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {overrides.map((o, i) => (
          <div key={i} className="flex items-center gap-3 rounded-lg bg-muted/30 p-2">
            <SkinCover skin={library.find((s) => s.id === o.fromId)!} className="size-8" />
            <div className="min-w-0 flex-1 text-sm">
              <span className="font-mono">{o.element}</span> <span className="text-muted-foreground">from {library.find((s) => s.id === o.fromId)?.name}</span>
            </div>
            <Button size="icon-xs" variant="ghost" onClick={() => setOverrides(overrides.filter((_, j) => j !== i))} aria-label="Remove">
              <Trash2 />
            </Button>
          </div>
        ))}
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search elements in all imported skins…" />
        {hits.length > 0 && (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2">
            {hits.map((h) => (
              <button
                key={h.skin.id + h.name}
                onClick={() => setOverrides([...overrides.filter((o) => o.element !== h.name), { element: h.name, fromId: h.skin.id }])}
                className="flex flex-col gap-1 rounded-lg p-1 text-left transition hover:bg-accent"
                title={`${h.label} from ${h.skin.name}`}
              >
                <Thumb file={h.cover} className="aspect-square w-full" />
                <span className="truncate text-[10px]">{h.label.split('/').pop()}</span>
                <span className="truncate text-[10px] text-muted-foreground">{h.skin.name}</span>
              </button>
            ))}
          </div>
        )}
        {q.trim().length >= 2 && !hits.length && <p className="text-xs text-muted-foreground">No element matches.</p>}
        <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
          <Plus className="size-3" /> Tip: the Assets tab also has “Same element in other skins” for quick swaps on a skin you already made.
        </p>
      </CardContent>
    </Card>
  )
}
