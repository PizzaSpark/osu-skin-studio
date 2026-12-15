import { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Pause, Play, Upload, Maximize2, Volume2, VolumeX, X, Gauge } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { difficultyLabel, fromOszText, loadOsz, parseOsu, toCatch, toMania, type Beatmap } from '@/lib/beatmap'
import { demoMania, demoStd } from '@/lib/demo'
import { useActive, useStore } from '@/lib/store'
import { maniaKeyCounts } from '@/lib/mania'
import { background, type Frame } from '@/preview/common'
import { skinConfig } from '@/preview/config'
import { renderStd, newStdState } from '@/preview/std'
import { argonProgressRange, renderArgonStd } from '@/preview/argon'
import { renderMania } from '@/preview/mania'
import { renderCatch, newCatchState } from '@/preview/catch'
import { Textures } from '@/preview/textures'
import { lazerBase, type Skin } from '@/lib/skin'
import { argonPreviewSkin, argonSprites } from '@/lib/argon'

type Mode = 'osu' | 'mania' | 'catch'

export function Preview({ className = '' }: { className?: string }) {
  const active = useActive()
  const override = useStore((s) => s.previewOverride)
  const skin = override ?? active
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const [mode, setMode] = useState<Mode>('osu')
  const [keys, setKeys] = useState(4)
  const [playing, setPlaying] = useState(true)
  const [map, setMap] = useState<Beatmap | null>(null)
  const [muted, setMuted] = useState(false)
  const [mixed, setMixed] = useState(true)
  const [scrollMs, setScrollMs] = useState(520)
  // The seek bar is written straight to the DOM every frame (no React re-render), so it glides.
  const barRef = useRef<HTMLDivElement>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const clock = useRef({ t: 0, last: performance.now() })
  const seekTo = useRef<number | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const skinKeys = useMemo(() => (skin ? maniaKeyCounts(skin) : []), [skin])
  const keyOptions = useMemo(() => [...new Set([4, 7, ...skinKeys])].sort((a, b) => a - b), [skinKeys])

  // pick sensible defaults when a user map is loaded
  useEffect(() => {
    if (!map) return
    if (map.mode === 3) {
      setMode('mania')
      setKeys(Math.max(1, Math.round(map.cs)))
    } else if (map.mode === 2) setMode('catch')
    else setMode('osu')
  }, [map])

  // lazer draws argon with code. The osu! preview does the same (preview/argon.ts) and only needs a
  // few images; mania and catch use the image rebuild plus the skin's own colours.
  const base = lazerBase(skin)
  const argon = base === 'argon' || base === 'argon-pro' ? base : null
  const rebuild = mode !== 'osu'
  const [sprites, setSprites] = useState<Skin>()
  const [standIn, setStandIn] = useState<{ for: Skin; skin: Skin } | null>(null)
  const [standInError, setStandInError] = useState(false)
  useEffect(() => {
    if (!skin || !argon) return
    let alive = true
    setStandInError(false)
    const fail = () => alive && setStandInError(true)
    if (rebuild) argonPreviewSkin(skin, argon, false).then((s) => alive && setStandIn({ for: skin, skin: s }), fail)
    else argonSprites().then((s) => alive && setSprites(s), fail)
    return () => {
      alive = false
    }
  }, [skin, argon, rebuild])
  const standInReady = !!standIn && standIn.for === skin
  const waiting = !!argon && rebuild && !standInReady
  // argon's osu! renderer takes its images from argon and its combo colours from the skin
  const styled = argon && rebuild && standInReady ? standIn.skin : skin
  const images = argon && !rebuild ? sprites : styled
  const tex = useMemo(() => new Textures(images), [images])
  const cfg = useMemo(() => skinConfig(styled), [styled])
  const bgBitmap = useRef<ImageBitmap | null>(null)
  useEffect(() => {
    bgBitmap.current = null
    if (map?.background) createImageBitmap(map.background).then((b) => (bgBitmap.current = b)).catch(() => {})
  }, [map])

  // audio for user maps
  useEffect(() => {
    audioRef.current?.pause()
    audioRef.current = null
    if (!map?.audio) return
    const a = new Audio(URL.createObjectURL(map.audio))
    a.volume = 0.5
    audioRef.current = a
    return () => {
      a.pause()
      URL.revokeObjectURL(a.src)
    }
  }, [map])

  useEffect(() => {
    const a = audioRef.current
    if (!a) return
    a.muted = muted
    if (playing) a.play().catch(() => {})
    else a.pause()
  }, [playing, muted, map])

  const bm = map ?? demoStd()
  const content = useMemo(() => {
    if (mode === 'mania') {
      const objects = map ? toMania(map, keys) : demoMania(keys)
      return { mania: objects, end: Math.max(...objects.map((o) => o.endTime), 0) }
    }
    if (mode === 'catch') {
      const objects = toCatch(bm)
      return { catch: objects, end: Math.max(...objects.map((o) => o.time), 0) }
    }
    return { std: bm, end: Math.max(...bm.objects.map((o) => o.endTime), 0) }
  }, [mode, keys, map, bm])

  const start = map ? Math.max(0, (map.objects[0]?.time ?? 0) - 1500) : 0
  const end = content.end + 1200

  useEffect(() => {
    clock.current.t = start
    if (audioRef.current) audioRef.current.currentTime = start / 1000
  }, [start, mode, keys, map])

  useEffect(() => {
    const canvas = canvasRef.current!
    const ctx = canvas.getContext('2d')!
    const layerCanvas = document.createElement('canvas')
    const layer = layerCanvas.getContext('2d')!
    const std = newStdState()
    const ctch = newCatchState()
    let raf = 0
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const rect = canvas.getBoundingClientRect()
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const W = Math.max(1, Math.round(rect.width * dpr))
      const H = Math.max(1, Math.round(rect.height * dpr))
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W
        canvas.height = H
      }
      if (layerCanvas.width !== W || layerCanvas.height !== H) {
        layerCanvas.width = W
        layerCanvas.height = H
      }
      const now = performance.now()
      const dt = now - clock.current.last
      clock.current.last = now
      const audio = audioRef.current
      if (seekTo.current !== null) {
        clock.current.t = seekTo.current
        if (audio) audio.currentTime = seekTo.current / 1000
        seekTo.current = null
      } else if (audio && playing && !audio.paused) clock.current.t = audio.currentTime * 1000
      else if (playing) clock.current.t += dt
      if (clock.current.t > end) {
        clock.current.t = start
        if (audio) audio.currentTime = start / 1000
      }
      const t = clock.current.t
      const f: Frame = { ctx, W, H, t, tex, cfg, layer }
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = 'source-over'
      background(f, bgBitmap.current, mode === 'mania' ? 0.85 : 0.72)
      if (waiting) return
      if (content.std && argon) renderArgonStd(f, content.std, argon === 'argon-pro', mixed)
      else if (content.std) renderStd(f, content.std, std, mixed)
      else if (content.mania) renderMania(f, content.mania, { keys, scrollMs, mixed })
      else if (content.catch) renderCatch(f, content.catch, bm.cs, bm.ar, ctch)
      const p = Math.max(0, Math.min(1, (t - start) / Math.max(1, end - start)))
      if (barRef.current) barRef.current.style.transform = `scaleX(${p})`
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [tex, cfg, content, keys, scrollMs, playing, start, end, mode, bm, argon, waiting, mixed])

  async function onFile(file: File) {
    try {
      let next: Beatmap
      if (/\.osz$/i.test(file.name) || /\.zip$/i.test(file.name)) next = await loadOsz(await file.arrayBuffer())
      else next = parseOsu(await file.text())
      if (!next.objects.length) throw new Error('This difficulty has no hit objects')
      setMap(next)
      setPlaying(true)
      toast.success(`Loaded ${next.artist ? next.artist + ' - ' : ''}${next.title} [${next.version}]`)
    } catch (e) {
      toast.error('Could not load that map', { description: String((e as Error).message ?? e) })
    }
  }

  async function pickDifficulty(name: string) {
    if (!map?.zip || !map.difficulties) return
    const d = map.difficulties.find((x) => x.name === name)
    if (!d) return
    setMap(await fromOszText(map.zip, map.difficulties, d))
  }

  const currentDiff = map?.difficulties?.find((d) => parseOsu(d.text).version === map.version)?.name

  return (
    <div className={`flex min-h-0 min-w-0 flex-col gap-2 ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup type="single" value={mode} onValueChange={(v) => v && setMode(v as Mode)} variant="outline" size="sm">
          <ToggleGroupItem value="osu">osu!</ToggleGroupItem>
          <ToggleGroupItem value="mania">mania</ToggleGroupItem>
          <ToggleGroupItem value="catch">catch</ToggleGroupItem>
        </ToggleGroup>
        {mode === 'mania' && (
          <Select value={String(keys)} onValueChange={(v) => setKeys(parseInt(v, 10))}>
            <SelectTrigger size="sm" className="w-[84px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: 10 }, (_, i) => i + 1)
                .filter((k) => keyOptions.includes(k) || k <= 10)
                .map((k) => (
                  <SelectItem key={k} value={String(k)}>
                    {k}K{skinKeys.includes(k) ? ' ●' : ''}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        )}
        <div className="ml-auto flex items-center gap-1">
          {mode === 'mania' && (
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="flex w-28 items-center gap-2 px-1">
                  <Gauge className="size-4 shrink-0 text-muted-foreground" />
                  <Slider min={250} max={1200} step={10} value={[1450 - scrollMs]} onValueChange={([v]) => setScrollMs(1450 - v)} />
                </div>
              </TooltipTrigger>
              <TooltipContent>Scroll speed</TooltipContent>
            </Tooltip>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="icon-sm" variant="ghost" onClick={() => setPlaying((p) => !p)} aria-label={playing ? 'Pause' : 'Play'}>
                {playing ? <Pause /> : <Play />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{playing ? 'Pause' : 'Play'}</TooltipContent>
          </Tooltip>
          {map?.audio && (
            <Button size="icon-sm" variant="ghost" onClick={() => setMuted((m) => !m)} aria-label="Mute">
              {muted ? <VolumeX /> : <Volume2 />}
            </Button>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="icon-sm" variant="ghost" onClick={() => wrapRef.current?.requestFullscreen?.()} aria-label="Fullscreen">
                <Maximize2 />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Fullscreen</TooltipContent>
          </Tooltip>
        </div>
      </div>

      {/* 16:9 gameplay screen, letterboxed to whatever space the panel has */}
      <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col items-center gap-2 overflow-hidden" style={{ containerType: 'size' }}>
      <div ref={wrapRef} className="relative shrink-0 overflow-hidden rounded-xl border bg-black" style={{ width: 'min(100cqw, calc((100cqh - 72px) * 16 / 9))', aspectRatio: '16 / 9' }}>
        <canvas ref={canvasRef} className="absolute inset-0 size-full" />
        {override && (
          <div className="pointer-events-none absolute left-3 top-3 rounded-full bg-primary/90 px-2.5 py-1 text-xs font-semibold text-primary-foreground shadow">
            Mixer preview
          </div>
        )}
        {waiting && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-sm text-white/80">
            {standInError ? 'Couldn’t load argon. Check your connection and reload.' : <><Loader2 className="size-4 animate-spin" /> Loading argon…</>}
          </div>
        )}
        {argon && content.std ? (
          // argon's HUD has its own song progress bar here, so seeking happens on that
          <div
            className="absolute inset-x-[5%] bottom-0 h-[5%] min-h-2 cursor-pointer"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect()
              const [from, to] = argonProgressRange(bm)
              seekTo.current = from + ((e.clientX - r.left) / r.width) * (to - from)
            }}
          />
        ) : (
          <div
            className="absolute inset-x-0 bottom-0 h-1.5 cursor-pointer bg-white/10"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect()
              seekTo.current = start + ((e.clientX - r.left) / r.width) * (end - start)
            }}
          >
            <div ref={barRef} className="h-full w-full origin-left bg-primary will-change-transform" style={{ transform: 'scaleX(0)' }} />
          </div>
        )}
      </div>

      <div className="flex w-full flex-wrap items-center gap-2 text-xs text-muted-foreground" style={{ maxWidth: 'min(100cqw, calc((100cqh - 72px) * 16 / 9))' }}>
        <input
          ref={fileRef}
          type="file"
          accept=".osz,.osu,.zip"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) onFile(f)
            e.target.value = ''
          }}
        />
        <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
          <Upload /> Load .osz / .osu
        </Button>
        {mode !== 'catch' && (
          <label className="flex cursor-pointer items-center gap-2 text-foreground">
            <Switch checked={mixed} onCheckedChange={setMixed} />
            Show 100s, 50s and misses
          </label>
        )}
        {map ? (
          <>
            <span className="truncate">
              {map.artist} - {map.title}
            </span>
            {map.difficulties && map.difficulties.length > 1 && (
              <Select value={currentDiff} onValueChange={pickDifficulty}>
                <SelectTrigger size="sm" className="max-w-56">
                  <SelectValue placeholder={map.version} />
                </SelectTrigger>
                <SelectContent>
                  {map.difficulties.map((d) => (
                    <SelectItem key={d.name} value={d.name}>
                      {difficultyLabel(d.text)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <Button size="icon-sm" variant="ghost" onClick={() => setMap(null)} aria-label="Back to demo map">
              <X />
            </Button>
          </>
        ) : (
          <span>Autoplaying the built-in demo map. Load your own map to see it with your skin.</span>
        )}
      </div>
      </div>
    </div>
  )
}
