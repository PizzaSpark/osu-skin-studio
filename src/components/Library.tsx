import { useRef, useState } from 'react'
import { Copy, FilePlus2, FolderOpen, MoreHorizontal, Package, Pencil, Plus, Sparkles, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ScrollArea } from '@/components/ui/scroll-area'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { BUILTINS, buildArgon, buildLazerSkin, type BuiltinId } from '@/lib/argon'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { filesFromInput } from '@/lib/drop'
import { duplicateSkin, editIni, formatBytes, totalSize, type Skin } from '@/lib/skin'
import { ensureSection, setValue } from '@/lib/ini'
import { importFiles, newBlankSkin, useStore, type DroppedFile } from '@/lib/store'
import { cn } from '@/lib/utils'
import { SkinCover } from './Thumb'

/** Add one of osu!'s default skins to the library. */
export async function addBuiltin(id: BuiltinId) {
  const st = useStore.getState()
  if (id !== 'argon-images') {
    // the real skin: lazer draws it, so this is just skin.ini + skininfo.json
    const skin = buildLazerSkin(id)
    st.addSkins([skin])
    toast.success(`Added “${skin.name}”`, { description: 'lazer draws this one itself. Change its combo colours in Settings and its hitsounds in Assets or the Mixer.' })
    return
  }
  const info = BUILTINS.find((b) => b.id === id)!
  st.setProgress({ title: `Building ${info.name}`, detail: 'Drawing circles, sliders, cursor and mania notes…', value: 0.05 })
  try {
    const skin = await buildArgon('argon', (f, detail) => useStore.getState().setProgress({ title: `Building ${info.name}`, detail, value: 0.05 + f * 0.9 }))
    st.setProgress({ title: 'Done', detail: `${skin.name} ready`, value: 1 })
    await new Promise((r) => setTimeout(r, 300))
    st.addSkins([skin])
    toast.success(`Added “${skin.name}”`, { description: 'Argon as normal images: mix its parts into other skins or recolour them.' })
  } catch (e) {
    toast.error(`Couldn't build ${info.name}`, { description: String((e as Error)?.message ?? e) })
  } finally {
    st.setProgress(null)
  }
}

export function BuiltinMenu({ children }: { children: React.ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel>osu! default skins</DropdownMenuLabel>
        {BUILTINS.map((b) => (
          <DropdownMenuItem key={b.id} onSelect={() => addBuiltin(b.id)} className="flex-col items-start gap-0.5">
            <span className="flex items-center gap-2 font-semibold">
              <Sparkles className="text-primary" /> {b.name}
            </span>
            <span className="text-xs text-muted-foreground">{b.description}</span>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={newBlankSkin}>
          <FilePlus2 /> Blank skin
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export async function runImport(items: DroppedFile[]) {
  const st = useStore.getState()
  if (!items.length) {
    st.setProgress(null)
    return
  }
  st.setProgress({ title: 'Importing', detail: `${items.length > 1 ? items.length + ' files' : items[0].file.name}…`, value: 0 })
  try {
    const skins = await importFiles(items, (p) => useStore.getState().setProgress(p))
    st.setProgress({ title: 'Done', detail: `${skins.length === 1 ? skins[0].name : skins.length + ' skins'} ready`, value: 1 })
    await new Promise((r) => setTimeout(r, 350)) // let the bar visibly reach 100%
    if (!skins.length) {
      toast.error('Nothing to import', { description: 'Drop .osk/.zip skins, a skin folder, or image/sound files.' })
      return
    }
    st.addSkins(skins)
    toast.success(skins.length === 1 ? `Imported “${skins[0].name}”` : `Imported ${skins.length} skins`, {
      description: skins.some((s) => s.kind === 'pack') ? 'Loose files were added as an asset pack you can mix from.' : `${skins.reduce((n, s) => n + s.files.size, 0)} files`,
    })
  } catch (e) {
    toast.error('Import failed', { description: String((e as Error)?.message ?? e) })
  } finally {
    st.setProgress(null)
  }
}

export function ImportButtons({ compact = false }: { compact?: boolean }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const dirRef = useRef<HTMLInputElement>(null)
  return (
    <div className={cn('flex gap-2', compact ? '' : 'flex-wrap justify-center')}>
      <input ref={fileRef} type="file" multiple accept=".osk,.zip,.png,.jpg,.jpeg,.wav,.ogg,.mp3,.ini" className="hidden" onChange={(e) => { runImport(filesFromInput(e.target.files)); e.target.value = '' }} />
      <input
        ref={dirRef}
        type="file"
        className="hidden"
        webkitdirectory=""
        onChange={(e) => { runImport(filesFromInput(e.target.files)); e.target.value = '' }}
      />
      <Button size={compact ? 'sm' : 'lg'} onClick={() => fileRef.current?.click()} className={compact ? 'flex-1' : ''}>
        <Upload /> Import skins / files
      </Button>
      <Button size={compact ? 'icon-sm' : 'lg'} variant="outline" onClick={() => dirRef.current?.click()} aria-label="Import a skin folder" title="Import a skin folder">
        <FolderOpen /> {compact ? null : 'Import folder'}
      </Button>
    </div>
  )
}

export function Library({ onPick, className }: { onPick?: () => void; className?: string }) {
  const library = useStore((s) => s.library)
  const activeId = useStore((s) => s.activeId)
  const setActive = useStore((s) => s.setActive)
  const [renaming, setRenaming] = useState<Skin | null>(null)
  const [deleting, setDeleting] = useState<Skin | null>(null)
  const [name, setName] = useState('')

  return (
    <aside className={cn('flex min-h-0 flex-col border-r bg-sidebar', className)}>
      <div className="flex items-center justify-between px-4 pb-2 pt-4">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Library</h2>
        <BuiltinMenu>
          <Button size="xs" variant="ghost" className="text-primary" aria-label="Add a default or blank skin">
            <Plus /> Add skin
          </Button>
        </BuiltinMenu>
      </div>
      <div className="px-3 pb-3">
        <ImportButtons compact />
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <ul className="space-y-1 px-2 pb-4">
          {library.map((s) => (
            <li key={s.id}>
              <div
                role="button"
                tabIndex={0}
                onClick={() => {
                  setActive(s.id)
                  onPick?.()
                }}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return
                  setActive(s.id)
                  onPick?.()
                }}
                className={cn(
                  'group flex items-center gap-3 rounded-lg p-2 text-left outline-none transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring',
                  s.id === activeId && 'bg-sidebar-accent ring-1 ring-primary/60',
                )}
              >
                <SkinCover skin={s} className="size-11 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold leading-tight">{s.name}</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    {s.kind === 'pack' ? (
                      <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                        <Package className="size-3" /> assets
                      </Badge>
                    ) : null}
                    <span>{s.files.size} files</span>
                    <span>·</span>
                    <span>{formatBytes(totalSize(s))}</span>
                  </div>
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="icon-xs" variant="ghost" className="[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 data-[state=open]:opacity-100" onClick={(e) => e.stopPropagation()} aria-label="Skin actions">
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                    <DropdownMenuItem
                      onSelect={() => {
                        setName(s.name)
                        setRenaming(s)
                      }}
                    >
                      <Pencil /> Rename
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => {
                        const copy = duplicateSkin(s, `${s.name} (copy)`)
                        useStore.getState().addSkins([s.kind === 'skin' ? editIni(copy, (d) => setValue(ensureSection(d, 'General'), 'Name', copy.name)) : copy])
                      }}
                    >
                      <Copy /> Duplicate
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(s)}>
                      <Trash2 /> Remove from library
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </li>
          ))}
          {!library.length && (
            <li className="px-2 py-6 text-center text-xs text-muted-foreground">
              Your imported skins and asset packs show up here. Import several to mix them.
            </li>
          )}
        </ul>
      </ScrollArea>
      <div className="border-t p-3 text-[11px] leading-snug text-muted-foreground">
        Everything stays in this browser. Nothing is uploaded.
        <button className="ml-1 inline-flex items-center gap-0.5 text-primary hover:underline" onClick={newBlankSkin}>
          <Plus className="size-3" /> blank skin
        </button>
      </div>

      <Dialog open={!!renaming} onOpenChange={(o) => !o && setRenaming(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename skin</DialogTitle>
            <DialogDescription>Also updates Name in skin.ini, which is what lazer shows.</DialogDescription>
          </DialogHeader>
          <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          <DialogFooter>
            <Button
              onClick={() => {
                if (!renaming) return
                const n = name.trim() || renaming.name
                const next = renaming.kind === 'skin' ? editIni({ ...renaming, name: n }, (d) => setValue(ensureSection(d, 'General'), 'Name', n)) : { ...renaming, name: n }
                useStore.getState().updateById(renaming.id, next)
                setRenaming(null)
              }}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove “{deleting?.name}”?</DialogTitle>
            <DialogDescription>It is removed from this browser's library. Your original .osk file is not touched. Export it first if you edited it.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (deleting) useStore.getState().remove(deleting.id)
                setDeleting(null)
              }}
            >
              Remove
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </aside>
  )
}
