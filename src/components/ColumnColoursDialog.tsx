import { useEffect, useMemo, useState } from 'react'
import { Columns3 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { makeColumnVariants } from '@/lib/edits'
import { PALETTE } from '@/lib/image'
import { maniaSection } from '@/lib/ini'
import { columnType, maniaKeyCounts, partChain, PART_LABEL, type ManiaPart } from '@/lib/mania'
import { getIni, resolveImage } from '@/lib/skin'
import { useActive, useStore } from '@/lib/store'
import { DEFAULT_RECOLOUR, opFromState, RecolourControls, type RecolourState } from './RecolourDialog'
import { ElementThumb } from './Thumb'

const PRESETS: { name: string; colours: (keys: number) => string[]; names: (keys: number) => string[] }[] = [
  {
    name: 'Teto × Miku (outer red, inner teal)',
    colours: (k) => Array.from({ length: k }, (_, i) => (k % 2 && i === (k - 1) / 2 ? '#85CED1' : columnType(i, k) === '1' ? '#E82E4A' : '#39C5BB')),
    names: (k) => Array.from({ length: k }, (_, i) => (k % 2 && i === (k - 1) / 2 ? 'aqua' : columnType(i, k) === '1' ? 'red' : 'teal')),
  },
  {
    name: 'Miku (teal / aqua)',
    colours: (k) => Array.from({ length: k }, (_, i) => (columnType(i, k) === '1' ? '#39C5BB' : columnType(i, k) === 'S' ? '#1E5AA8' : '#85CED1')),
    names: (k) => Array.from({ length: k }, (_, i) => (columnType(i, k) === '1' ? 'teal' : columnType(i, k) === 'S' ? 'blue' : 'aqua')),
  },
  {
    name: 'Teto (red / white)',
    colours: (k) => Array.from({ length: k }, (_, i) => (columnType(i, k) === '2' ? '#FFFFFF' : '#E82E4A')),
    names: (k) => Array.from({ length: k }, (_, i) => (columnType(i, k) === '2' ? 'white' : 'red')),
  },
]

function nameFor(hex: string) {
  const p = PALETTE.find((x) => x.hex.toLowerCase() === hex.toLowerCase())
  return p ? p.name.split(' ').pop()!.toLowerCase() : hex.replace('#', '').toLowerCase()
}

export function ColumnColoursDialog({ open, onOpenChange, initialKeys }: { open: boolean; onOpenChange: (o: boolean) => void; initialKeys?: number }) {
  const skin = useActive()
  const update = useStore((s) => s.update)
  const counts = useMemo(() => (skin ? maniaKeyCounts(skin) : []), [skin])
  const [keys, setKeys] = useState(initialKeys ?? counts[0] ?? 4)
  const [colours, setColours] = useState<string[]>([])
  const [names, setNames] = useState<string[]>([])
  const [parts, setParts] = useState<ManiaPart[]>(['note', 'head', 'body', 'tail', 'keyD'])
  const [folder, setFolder] = useState('')
  const [rs, setRs] = useState<RecolourState>({ ...DEFAULT_RECOLOUR, kind: 'colorize', amount: 1 })
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open && initialKeys) setKeys(initialKeys)
  }, [open, initialKeys])
  useEffect(() => {
    const p = PRESETS[0]
    setColours(p.colours(keys))
    setNames(p.names(keys))
  }, [keys])

  if (!skin) return null
  const section = maniaSection(getIni(skin), keys)

  async function apply() {
    if (!skin) return
    setBusy(true)
    try {
      const res = await makeColumnVariants(skin, {
        keys,
        colours,
        names: names.map((n, i) => n || nameFor(colours[i])),
        parts,
        op: (to) => opFromState(rs, to),
        opts: rs.opts,
        folder: folder.trim().replace(/^\/+|\/+$/g, ''),
      })
      update(res.skin)
      toast.success(`Made ${res.created.length} recoloured image${res.created.length === 1 ? '' : 's'} for ${keys}K`, {
        description: res.skipped.length ? `${res.skipped.length} skipped: ${res.skipped.slice(0, 2).join('; ')}` : 'skin.ini [Mania] now points each column at its own image.',
      })
      onOpenChange(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto overflow-x-hidden sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Columns3 className="size-4 text-primary" /> Per-column colours
          </DialogTitle>
          <DialogDescription>
            Makes a recoloured copy of each column's note / key images and rewrites NoteImage&#123;i&#125;, KeyImage&#123;i&#125;D … in the [Mania] section for this key count.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
          <div className="space-y-4">
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1.5">
                <Label>Key count</Label>
                <Select value={String(keys)} onValueChange={(v) => setKeys(parseInt(v, 10))}>
                  <SelectTrigger className="w-28">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Array.from({ length: 10 }, (_, i) => i + 1).map((k) => (
                      <SelectItem key={k} value={String(k)}>
                        {k}K {counts.includes(k) ? '' : '(new)'}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Preset</Label>
                <Select
                  onValueChange={(v) => {
                    const p = PRESETS[parseInt(v, 10)]
                    setColours(p.colours(keys))
                    setNames(p.names(keys))
                  }}
                >
                  <SelectTrigger className="w-72">
                    <SelectValue placeholder="Pick a palette…" />
                  </SelectTrigger>
                  <SelectContent>
                    {PRESETS.map((p, i) => (
                      <SelectItem key={p.name} value={String(i)}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="folder">Save new images in</Label>
                <Input id="folder" value={folder} placeholder="next to the originals" onChange={(e) => setFolder(e.target.value)} className="w-44" />
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border bg-black/30 p-3">
              <div className="flex gap-2" style={{ minWidth: keys * 96 }}>
                {Array.from({ length: keys }, (_, i) => (
                  <div key={i} className="flex w-24 shrink-0 flex-col items-center gap-2 rounded-lg bg-muted/30 p-2">
                    <div className="text-[11px] font-semibold text-muted-foreground">Col {i + 1}</div>
                    <div className="h-10 w-full overflow-hidden rounded" style={{ background: colours[i] }} />
                    <ElementThumb skin={skin} name={partChain(section, 'note', i, keys)[0]} className="h-12 w-full" />
                    <ElementThumb skin={skin} name={partChain(section, 'key', i, keys)[0]} className="h-14 w-full" />
                    <label className="relative h-7 w-full cursor-pointer overflow-hidden rounded-md ring-1 ring-white/15" style={{ background: colours[i] }}>
                      <input
                        type="color"
                        value={colours[i] ?? '#ffffff'}
                        className="absolute inset-0 opacity-0"
                        onChange={(e) => {
                          const c = [...colours]
                          c[i] = e.target.value.toUpperCase()
                          setColours(c)
                          const n = [...names]
                          n[i] = nameFor(c[i])
                          setNames(n)
                        }}
                        aria-label={`Column ${i + 1} colour`}
                      />
                    </label>
                    <Input
                      value={names[i] ?? ''}
                      onChange={(e) => {
                        const n = [...names]
                        n[i] = e.target.value
                        setNames(n)
                      }}
                      className="h-7 px-1.5 text-center text-xs"
                      aria-label={`Column ${i + 1} file name suffix`}
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label>Recolour these parts</Label>
              <div className="flex flex-wrap gap-4">
                {(Object.keys(PART_LABEL) as ManiaPart[]).map((p) => (
                  <label key={p} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={parts.includes(p)} onCheckedChange={(c) => setParts((x) => (c ? [...x, p] : x.filter((y) => y !== p)))} />
                    {PART_LABEL[p]}
                  </label>
                ))}
              </div>
            </div>

            {!section && (
              <Alert>
                <AlertDescription>This skin has no [Mania] section for {keys}K yet. One will be added.</AlertDescription>
              </Alert>
            )}
            {!resolveImage(skin, partChain(section, 'note', 0, keys)[0]) && (
              <Alert variant="destructive">
                <AlertDescription>Column 1 has no note image to recolour. Import or mix in mania notes first.</AlertDescription>
              </Alert>
            )}
            <p className="text-xs text-muted-foreground">
              Tip: if coloured notes look black in lazer, turn off <em>Timing-based note colouring</em> in lazer's mania settings. It multiplies note colours.
            </p>
          </div>
          <div>
            <RecolourControls s={rs} set={(p) => setRs((x) => ({ ...x, ...p }))} hideTarget />
            <div className="mt-3 text-xs text-muted-foreground">The target colour of each column is set in the column strip.</div>
          </div>
        </div>
        <DialogFooter>
          <Button onClick={apply} disabled={busy || !parts.length}>
            {busy ? 'Working…' : `Create ${keys}K column colours`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
