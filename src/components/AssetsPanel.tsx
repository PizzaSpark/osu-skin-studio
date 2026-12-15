import { useMemo, useRef, useState } from 'react'
import { Columns3, Download, Film, Replace, Search, SquareCheck, Trash2, Wand2, X, Play } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { CATEGORIES, type CategoryId } from '@/lib/categories'
import { elementsOf, type Element } from '@/lib/elements'
import { fileUrl } from '@/lib/image'
import { download } from '@/lib/drop'
import { formatBytes, keyOf, norm, withFiles, basename, type Skin } from '@/lib/skin'
import { useActive, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'
import { Thumb } from './Thumb'
import { RecolourDialog } from './RecolourDialog'
import { LazerNote } from './LazerNote'
import { ColumnColoursDialog } from './ColumnColoursDialog'

export function AssetsPanel() {
  const skin = useActive()
  const selected = useStore((s) => s.selected)
  const select = useStore((s) => s.select)
  const [q, setQ] = useState('')
  const [cat, setCat] = useState<CategoryId | 'all'>('all')
  const [multi, setMulti] = useState<Set<string>>(new Set())
  const [recolour, setRecolour] = useState<{ files: Element['files']; title: string } | null>(null)
  const [columns, setColumns] = useState(false)

  const elements = useMemo(() => (skin ? elementsOf(skin) : []), [skin])
  const counts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const e of elements) c[e.category] = (c[e.category] ?? 0) + 1
    return c
  }, [elements])
  const shown = useMemo(() => {
    const qq = q.trim().toLowerCase()
    return elements.filter((e) => (cat === 'all' || e.category === cat) && (!qq || e.name.includes(qq)))
  }, [elements, cat, q])
  const current = elements.find((e) => e.name === selected)
  const wide = useMediaQuery('(min-width: 1280px)')

  if (!skin) return null
  const multiEls = elements.filter((e) => multi.has(e.name))

  return (
    <div className="flex h-full min-h-0 gap-4">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
        <LazerNote skin={skin} context="assets" />
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-48 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${elements.length} elements…`} className="pl-8" />
          </div>
          <Button variant={multi.size ? 'secondary' : 'outline'} size="sm" onClick={() => setMulti(multi.size ? new Set() : new Set(shown.filter((e) => !e.audio).map((e) => e.name)))}>
            <SquareCheck /> {multi.size ? 'Clear selection' : 'Select all shown'}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setColumns(true)}>
            <Columns3 /> Mania column colours
          </Button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <CatChip active={cat === 'all'} onClick={() => setCat('all')} label="All" count={elements.length} />
          {CATEGORIES.filter((c) => counts[c.id]).map((c) => (
            <CatChip key={c.id} active={cat === c.id} onClick={() => setCat(c.id)} label={c.label} count={counts[c.id]} />
          ))}
        </div>

        {multi.size > 0 && (
          <div className="flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-sm">
            <span className="font-medium">{multi.size} selected</span>
            <Button size="sm" className="ml-auto" onClick={() => setRecolour({ files: multiEls.flatMap((e) => e.files), title: `${multi.size} elements` })}>
              <Wand2 /> Recolour together
            </Button>
            <Button size="icon-sm" variant="ghost" onClick={() => setMulti(new Set())} aria-label="Clear selection">
              <X />
            </Button>
          </div>
        )}

        <ScrollArea className="min-h-0 flex-1 rounded-xl border bg-card/40">
          <div className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-2 p-2">
            {shown.map((e) => (
              <div
                key={e.name}
                role="button"
                tabIndex={0}
                onClick={() => select(e.name)}
                onKeyDown={(ev) => ev.key === 'Enter' && select(e.name)}
                className={cn(
                  'group relative flex flex-col gap-1.5 rounded-lg p-1.5 text-left outline-none transition hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
                  selected === e.name && 'bg-accent ring-1 ring-primary',
                )}
              >
                <Thumb file={e.cover} className="aspect-square w-full" />
                <div className="truncate text-[11px] leading-tight" title={e.label}>
                  {basename(e.label)}
                </div>
                <div className="absolute right-2.5 top-2.5 flex gap-1">
                  {e.frames > 1 && (
                    <Badge variant="secondary" className="h-4 px-1 text-[9px]">
                      <Film className="size-2.5" />
                      {e.frames}
                    </Badge>
                  )}
                  {e.hd && <Badge className="h-4 px-1 text-[9px]">HD</Badge>}
                </div>
                {!e.audio && (
                  <div className={cn('absolute left-2.5 top-2.5 transition', multi.has(e.name) ? 'opacity-100' : 'opacity-0 group-hover:opacity-100')} onClick={(ev) => ev.stopPropagation()}>
                    <Checkbox
                      checked={multi.has(e.name)}
                      onCheckedChange={(c) => {
                        const n = new Set(multi)
                        if (c) n.add(e.name)
                        else n.delete(e.name)
                        setMulti(n)
                      }}
                      className="bg-background/80"
                      aria-label={`Select ${e.label}`}
                    />
                  </div>
                )}
              </div>
            ))}
            {!shown.length && <div className="col-span-full py-16 text-center text-sm text-muted-foreground">No elements here.</div>}
          </div>
        </ScrollArea>
      </div>

      {!wide && current && (
        <Dialog open onOpenChange={(o) => !o && select(null)}>
          <DialogContent className="h-[85vh] p-0 sm:max-w-sm" showCloseButton={false}>
            <DialogTitle className="sr-only">{current.label}</DialogTitle>
            <AssetDetail skin={skin} el={current} onRecolour={() => setRecolour({ files: current.files, title: current.label })} />
          </DialogContent>
        </Dialog>
      )}
      <div className="hidden w-[300px] shrink-0 xl:block">
        {current ? (
          <AssetDetail skin={skin} el={current} onRecolour={() => setRecolour({ files: current.files, title: current.label })} />
        ) : (
          <div className="grid h-full place-items-center rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Pick an element to see it, recolour it, replace it, or swap it with the same element from another skin.</div>
        )}
      </div>

      {recolour && <RecolourDialog open onOpenChange={(o) => !o && setRecolour(null)} files={recolour.files} title={recolour.title} />}
      <ColumnColoursDialog open={columns} onOpenChange={setColumns} />
    </div>
  )
}

function CatChip({ active, onClick, label, count }: { active: boolean; onClick: () => void; label: string; count: number }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'rounded-full px-3 py-1 text-xs font-medium ring-1 ring-white/10 transition',
        active ? 'bg-primary text-primary-foreground ring-primary' : 'bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground',
      )}
    >
      {label} <span className="opacity-70">{count}</span>
    </button>
  )
}

function AssetDetail({ skin, el, onRecolour }: { skin: Skin; el: Element; onRecolour: () => void }) {
  const library = useStore((s) => s.library)
  const update = useStore((s) => s.update)
  const select = useStore((s) => s.select)
  const replaceRef = useRef<HTMLInputElement>(null)
  const [dims, setDims] = useState<Record<string, string>>({})

  const others = useMemo(
    () =>
      library
        .filter((s) => s.id !== skin.id)
        .map((s) => ({ skin: s, el: elementsOf(s).find((x) => x.name === el.name) }))
        .filter((x): x is { skin: Skin; el: Element } => !!x.el),
    [library, skin.id, el.name],
  )

  function swapFrom(src: Skin, other: Element) {
    const next = withFiles(skin, (files) => {
      for (const f of el.files) files.delete(keyOf(f.path))
      for (const f of other.files) files.set(keyOf(f.path), { path: norm(f.path), data: f.data })
    })
    update(next)
    toast.success(`Took ${basename(el.label)} from “${src.name}”`)
  }

  async function replaceWith(file: File) {
    const data = new Uint8Array(await file.arrayBuffer())
    const is2xUpload = /@2x\./i.test(file.name)
    const target = el.files.find((f) => /@2x\./i.test(f.path) === is2xUpload && !/-\d+(@2x)?\.[a-z]+$/i.test(f.path)) ?? el.cover
    const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
    const path = target.path.replace(/\.[^./]+$/, ext)
    update(
      withFiles(skin, (files) => {
        files.delete(keyOf(target.path))
        files.set(keyOf(path), { path, data })
      }),
    )
    toast.success(`Replaced ${basename(target.path)}`)
  }

  return (
    <div className="flex h-full min-h-0 flex-col rounded-xl border bg-card">
      <div className="flex items-start gap-2 p-3">
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold" title={el.label}>
            {basename(el.label)}
          </div>
          <div className="truncate text-xs text-muted-foreground">{el.label}</div>
        </div>
        <Button size="icon-xs" variant="ghost" onClick={() => select(null)} aria-label="Close">
          <X />
        </Button>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-4 px-3 pb-3">
          {el.audio ? (
            <audio controls src={fileUrl(el.cover)} className="w-full" />
          ) : (
            <Thumb file={el.cover} className="aspect-square w-full rounded-lg" />
          )}
          <div className="grid grid-cols-2 gap-2">
            {!el.audio && (
              <Button size="sm" onClick={onRecolour}>
                <Wand2 /> Recolour
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => replaceRef.current?.click()}>
              <Replace /> Replace
            </Button>
            <Button size="sm" variant="outline" onClick={() => el.files.forEach((f) => download(new Blob([f.data as BlobPart]), basename(f.path)))}>
              <Download /> Download
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="text-destructive"
              onClick={() => {
                update(withFiles(skin, (files) => el.files.forEach((f) => files.delete(keyOf(f.path)))))
                select(null)
                toast(`Deleted ${basename(el.label)}`, { description: 'Undo with Ctrl+Z.' })
              }}
            >
              <Trash2 /> Delete
            </Button>
            <input
              ref={replaceRef}
              type="file"
              accept={el.audio ? '.wav,.ogg,.mp3' : '.png,.jpg,.jpeg'}
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) replaceWith(f)
                e.target.value = ''
              }}
            />
          </div>

          <div>
            <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Files</div>
            <ul className="space-y-1 text-xs">
              {el.files.map((f) => (
                <li key={f.path} className="flex items-center justify-between gap-2 rounded bg-muted/30 px-2 py-1">
                  <span className="truncate" title={f.path}>
                    {basename(f.path)}
                  </span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {dims[f.path] ?? (
                      <img
                        src={el.audio ? undefined : fileUrl(f)}
                        alt=""
                        className="hidden"
                        onLoad={(e) => {
                          const v = `${e.currentTarget.naturalWidth}×${e.currentTarget.naturalHeight}`
                          setDims((d) => ({ ...d, [f.path]: v }))
                        }}
                      />
                    )}{' '}
                    {formatBytes(f.data.byteLength)}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <Separator />
          <div>
            <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Same element in other skins</div>
            {others.length ? (
              <div className="grid grid-cols-3 gap-2">
                {others.map(({ skin: s, el: o }) => (
                  <button key={s.id} onClick={() => swapFrom(s, o)} className="group flex flex-col gap-1 rounded-lg p-1 text-left transition hover:bg-accent" title={`Use this one from “${s.name}”`}>
                    {o.audio ? (
                      <div className="grid aspect-square place-items-center rounded-md bg-muted/40" onClick={(e) => { e.stopPropagation(); new Audio(fileUrl(o.cover)).play() }}>
                        <Play className="size-4" />
                      </div>
                    ) : (
                      <Thumb file={o.cover} className="aspect-square w-full" />
                    )}
                    <span className="line-clamp-2 text-[10px] leading-tight text-muted-foreground group-hover:text-foreground">{s.name}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Import more skins to swap this element with theirs in one click.</p>
            )}
          </div>
        </div>
      </ScrollArea>
    </div>
  )
}
