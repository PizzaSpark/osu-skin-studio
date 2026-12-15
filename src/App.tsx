import { useEffect, useState } from 'react'
import { Blend, Download, Images, Library as LibraryIcon, Loader2, PanelRightClose, PanelRightOpen, Pencil, Play, Redo2, ShieldCheck, SlidersHorizontal, Undo2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Toaster } from '@/components/ui/sonner'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Library, ImportButtons, runImport, addBuiltin } from '@/components/Library'
import { BUILTINS } from '@/lib/argon'
import { AssetsPanel } from '@/components/AssetsPanel'
import { SettingsPanel } from '@/components/SettingsPanel'
import { MixerPanel } from '@/components/MixerPanel'
import { CheckPanel, useIssues } from '@/components/CheckPanel'
import { Preview } from '@/components/Preview'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { download, filesFromDataTransfer } from '@/lib/drop'
import { exportOsk, formatBytes, safeFileName, totalSize } from '@/lib/skin'
import { useActive, useStore, type Tab } from '@/lib/store'
import { cn } from '@/lib/utils'
import { useSmooth } from '@/lib/useSmooth'
import { useMediaQuery } from '@/lib/useMediaQuery'

type MobileView = 'skins' | 'edit' | 'preview'

export default function App() {
  const ready = useStore((s) => s.ready)
  const library = useStore((s) => s.library)
  const tab = useStore((s) => s.tab)
  const setTab = useStore((s) => s.setTab)
  const busy = useStore((s) => s.busy)
  const progress = useStore((s) => s.progress)
  const active = useActive()
  const history = useStore((s) => (s.activeId ? s.history[s.activeId] : undefined))
  const issues = useIssues()
  const errors = issues.filter((i) => i.severity === 'error').length
  const [dragging, setDragging] = useState(false)
  const [showPreview, setShowPreview] = useState(() => (localStorage.getItem('showPreview') ?? (window.innerWidth >= 1100 ? '1' : '0')) !== '0')
  const [confirmExport, setConfirmExport] = useState(false)
  const [exporting, setExporting] = useState(false)
  // Phones and small tablets get one full-screen view at a time with a bottom tab bar.
  const wide = useMediaQuery('(min-width: 1024px)')
  const [view, setView] = useState<MobileView>('edit')

  useEffect(() => {
    useStore.getState().init()
  }, [])
  useEffect(() => localStorage.setItem('showPreview', showPreview ? '1' : '0'), [showPreview])

  // Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, [contenteditable]')) return
      if (!(e.ctrlKey || e.metaKey)) return
      const k = e.key.toLowerCase()
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault()
        useStore.getState().undo()
      } else if ((k === 'z' && e.shiftKey) || k === 'y') {
        e.preventDefault()
        useStore.getState().redo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // whole-window drag & drop
  useEffect(() => {
    let depth = 0
    const enter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return
      depth++
      setDragging(true)
    }
    const leave = () => {
      depth = Math.max(0, depth - 1)
      if (!depth) setDragging(false)
    }
    const over = (e: DragEvent) => e.preventDefault()
    const drop = async (e: DragEvent) => {
      e.preventDefault()
      depth = 0
      setDragging(false)
      if (!e.dataTransfer) return
      useStore.getState().setProgress({ title: 'Importing', detail: 'Reading dropped files…' })
      const items = await filesFromDataTransfer(e.dataTransfer)
      const maps = items.filter((i) => /\.(osz|osu)$/i.test(i.file.name))
      if (maps.length) toast.info('Load beatmaps with the “Load .osz / .osu” button under the preview.')
      runImport(items.filter((i) => !/\.(osz|osu)$/i.test(i.file.name)))
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragleave', leave)
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
    }
  }, [])

  const editor = (
    <>
      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="-mx-1 shrink-0 overflow-x-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <TabsList>
          <TabsTrigger value="assets">
            <Images /> Assets
          </TabsTrigger>
          <TabsTrigger value="settings">
            <SlidersHorizontal /> Settings
          </TabsTrigger>
          <TabsTrigger value="mixer">
            <Blend /> Mixer
          </TabsTrigger>
          <TabsTrigger value="check">
            <ShieldCheck /> Check
            {issues.length > 0 && (
              <span className={cn('ml-1 rounded-full px-1.5 text-[10px] font-bold', errors ? 'bg-destructive text-white' : 'bg-amber-400/80 text-black')}>
                {errors || issues.filter((i) => i.severity === 'warning').length || issues.length}
              </span>
            )}
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <div className="min-h-0 flex-1">
        <ErrorBoundary key={tab} label={tab}>
          {tab === 'assets' && <AssetsPanel />}
          {tab === 'settings' && <SettingsPanel />}
          {tab === 'mixer' && <MixerPanel />}
          {tab === 'check' && <CheckPanel />}
        </ErrorBoundary>
      </div>
    </>
  )

  async function doExport() {
    if (!active) return
    setExporting(true)
    try {
      const blob = await exportOsk(active)
      download(blob, `${safeFileName(active.name)}.osk`)
      toast.success(`Exported ${safeFileName(active.name)}.osk`, { description: `${formatBytes(blob.size)} · open it with osu! (lazer) to import.` })
    } finally {
      setExporting(false)
      setConfirmExport(false)
    }
  }

  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex h-dvh flex-col overflow-hidden">
        <header className="lazer-header flex h-14 shrink-0 items-center gap-2 border-b px-3 sm:gap-3 sm:px-4">
          <div className="flex shrink-0 items-center gap-2.5">
            <img src="/favicon.svg" alt="" className="size-7" />
            <div className="leading-none">
              <div className="text-[15px] font-bold tracking-tight">
                skin<span className="text-primary">studio</span>
              </div>
              <div className="hidden whitespace-nowrap text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground sm:block">osu! skin studio</div>
            </div>
          </div>
          {active && (
            <div className="ml-4 hidden min-w-0 items-center gap-2 md:flex">
              <span className="truncate text-sm font-semibold">{active.name}</span>
              <Badge variant="secondary" className="shrink-0">
                {active.files.size} files · {formatBytes(totalSize(active))}
              </Badge>
            </div>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-1.5">
            <IconBtn label="Undo (Ctrl+Z)" onClick={() => useStore.getState().undo()} disabled={!history?.past.length}>
              <Undo2 />
            </IconBtn>
            <IconBtn label="Redo (Ctrl+Shift+Z)" onClick={() => useStore.getState().redo()} disabled={!history?.future.length}>
              <Redo2 />
            </IconBtn>
            {wide && (
              <IconBtn label={showPreview ? 'Hide preview' : 'Show preview'} onClick={() => setShowPreview((p) => !p)}>
                {showPreview ? <PanelRightClose /> : <PanelRightOpen />}
              </IconBtn>
            )}
            <Button disabled={!active || active.kind === 'pack' || exporting} onClick={() => (errors ? setConfirmExport(true) : doExport())} className="ml-1" aria-label="Export .osk">
              {exporting ? <Loader2 className="animate-spin" /> : <Download />} <span className="hidden sm:inline">Export .osk</span>
              <span className="sm:hidden">Export</span>
            </Button>
          </div>
        </header>

        {!ready ? (
          <div className="grid flex-1 place-items-center text-muted-foreground">
            <div className="flex flex-col items-center gap-3 text-sm">
              <Loader2 className="size-6 animate-spin text-primary" />
              Opening your skin library…
            </div>
          </div>
        ) : !library.length ? (
          <Welcome />
        ) : !wide ? (
          <MobileWorkspace view={view} setView={setView} editor={editor} />
        ) : (
          <div className={cn('grid min-h-0 flex-1', showPreview ? 'grid-cols-[260px_minmax(0,1fr)_minmax(420px,44%)]' : 'grid-cols-[260px_minmax(0,1fr)]')}>
            <Library />
            <main className="flex min-h-0 flex-col gap-3 p-4">{editor}</main>
            {showPreview && (
              <section className="flex min-h-0 min-w-0 flex-col border-l bg-sidebar/60 p-4">
                <div className="mb-2 flex items-center justify-between">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Live preview</h2>
                </div>
                <ErrorBoundary label="the preview">
                  <Preview className="min-h-0 flex-1" />
                </ErrorBoundary>
              </section>
            )}
          </div>
        )}

        <footer className="hidden h-7 shrink-0 items-center justify-between border-t bg-sidebar px-4 text-[11px] text-muted-foreground lg:flex">
          <span>Fan-made tool, not affiliated with ppy or osu!. Your skins never leave this browser. Argon sounds and score font © ppy, CC BY-NC 4.0.</span>
          {busy && (
            <span className="flex items-center gap-1.5 text-foreground">
              <Loader2 className="size-3 animate-spin" /> {busy}
            </span>
          )}
        </footer>
      </div>

      {progress && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-background/70 backdrop-blur-sm" role="status" aria-live="polite" data-import-overlay>
          <div className="w-[min(420px,90vw)] space-y-4 rounded-2xl border bg-card p-6 shadow-2xl">
            <div className="flex items-center gap-3">
              <Loader2 className="size-6 shrink-0 animate-spin text-primary" />
              <div className="min-w-0">
                <div className="font-semibold">{progress.title}</div>
                <div className="truncate text-sm text-muted-foreground">{progress.detail}</div>
              </div>
            </div>
            <SmoothBar value={progress.value} />
          </div>
        </div>
      )}

      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-background/80 backdrop-blur-sm">
          <div className="rounded-3xl border-2 border-dashed border-primary px-16 py-12 text-center">
            <Upload className="mx-auto mb-3 size-10 text-primary" />
            <div className="text-xl font-semibold">Drop to import</div>
            <div className="text-sm text-muted-foreground">.osk / .zip skins, skin folders, or loose images & sounds</div>
          </div>
        </div>
      )}

      <Dialog open={confirmExport} onOpenChange={setConfirmExport}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Export with {errors} problem{errors === 1 ? '' : 's'}?</DialogTitle>
            <DialogDescription>Some images that skin.ini points to are missing. lazer will draw nothing for them. You can fix them in the Check tab first.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setConfirmExport(false)
                setTab('check')
              }}
            >
              Show problems
            </Button>
            <Button onClick={doExport}>Export anyway</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Toaster theme="dark" richColors position="bottom-center" />
    </TooltipProvider>
  )
}

function SmoothBar({ value }: { value?: number }) {
  const v = useSmooth(value ?? 0)
  return (
    <div className="flex items-center gap-3">
      <div className="relative flex-1">
        <Progress value={v * 100} className="h-2 [&>[data-slot=progress-indicator]]:transition-none" />
        {value === undefined && <div className="absolute inset-0 animate-pulse rounded-full bg-primary/25" />}
      </div>
      <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">{Math.round(v * 100)}%</span>
    </div>
  )
}

function IconBtn({ label, children, ...props }: React.ComponentProps<typeof Button> & { label: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button size="icon" variant="ghost" aria-label={label} {...props}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

function MobileWorkspace({ view, setView, editor }: { view: MobileView; setView: (v: MobileView) => void; editor: React.ReactNode }) {
  const active = useActive()
  const items: { id: MobileView; label: string; icon: React.ReactNode }[] = [
    { id: 'skins', label: 'Skins', icon: <LibraryIcon /> },
    { id: 'edit', label: 'Edit', icon: <Pencil /> },
    { id: 'preview', label: 'Preview', icon: <Play /> },
  ]
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col">
        {view === 'skins' && <Library className="flex-1 border-r-0" onPick={() => setView('edit')} />}
        {view === 'edit' && (
          <main className="flex min-h-0 flex-1 flex-col gap-3 p-3">
            {active && (
              <button className="flex min-w-0 items-center gap-2 text-left text-sm font-semibold" onClick={() => setView('skins')}>
                <span className="truncate">{active.name}</span>
                <span className="shrink-0 text-xs font-normal text-primary">Switch</span>
              </button>
            )}
            {editor}
          </main>
        )}
        {view === 'preview' && (
          <section className="flex min-h-0 flex-1 flex-col p-3">
            <ErrorBoundary label="the preview">
              <Preview className="min-h-0 flex-1" />
            </ErrorBoundary>
          </section>
        )}
      </div>
      <nav className="grid shrink-0 grid-cols-3 border-t bg-sidebar pb-[env(safe-area-inset-bottom)]">
        {items.map((it) => (
          <button
            key={it.id}
            onClick={() => setView(it.id)}
            aria-current={view === it.id ? 'page' : undefined}
            className={cn(
              'flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors [&_svg]:size-5',
              view === it.id ? 'text-primary' : 'text-muted-foreground',
            )}
          >
            {it.icon}
            {it.label}
          </button>
        ))}
      </nav>
    </>
  )
}

function Welcome() {
  return (
    <div className="grid min-h-0 flex-1 overflow-auto lg:grid-cols-[minmax(0,1fr)_minmax(420px,45%)]">
      <div className="flex flex-col justify-center gap-6 p-5 sm:gap-8 sm:p-10">
        <div className="space-y-3">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl md:text-5xl">
            Make the skin you <span className="text-primary">actually</span> want.
          </h1>
          <p className="max-w-xl text-base text-muted-foreground sm:text-lg">
            Import your osu! skins, mix the best parts of each, recolour notes and circles in a click, check what lazer would break on, and export a fresh .osk. With live gameplay preview.
          </p>
        </div>
        <div className="max-w-xl rounded-3xl border-2 border-dashed border-primary/40 bg-primary/5 p-5 sm:p-8">
          <ImportButtons />
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-sm">
            <span className="text-muted-foreground">or start from</span>
            {BUILTINS.map((b) => (
              <Button key={b.id} size="sm" variant="secondary" onClick={() => addBuiltin(b.id)}>
                {b.name}
              </Button>
            ))}
          </div>
          <p className="mt-4 text-center text-sm text-muted-foreground"><span className="hidden sm:inline">or drop .osk files, skin folders or loose images anywhere on this page</span><span className="sm:hidden">.osk files, .zip skins or loose images</span></p>
        </div>
        <ol className="grid max-w-2xl gap-3 sm:grid-cols-3">
          {[
            ['Import', 'Many skins at once, plus loose element files.'],
            ['Mix & recolour', 'Interface from one, gameplay from another, cursor from a third.'],
            ['Preview & export', 'osu!, mania and catch autoplay, then download .osk.'],
          ].map(([t, d], i) => (
            <li key={t} className="rounded-2xl bg-card p-4">
              <div className="mb-1 text-xs font-bold text-primary">0{i + 1}</div>
              <div className="font-semibold">{t}</div>
              <div className="text-sm text-muted-foreground">{d}</div>
            </li>
          ))}
        </ol>
      </div>
      <div className="flex flex-col border-t bg-sidebar/60 p-4 sm:p-6 lg:min-h-[480px] lg:border-t-0 lg:border-l">
        <Preview className="min-h-0 flex-1" />
      </div>
    </div>
  )
}
