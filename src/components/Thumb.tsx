import { ImageOff, Music } from 'lucide-react'
import { fileUrl } from '@/lib/image'
import { isAudio, resolveImage, type Skin, type SkinFile } from '@/lib/skin'
import { cn } from '@/lib/utils'

export function Thumb({ file, className, checker = true }: { file?: SkinFile; className?: string; checker?: boolean }) {
  if (!file)
    return (
      <div className={cn('grid place-items-center rounded-md bg-muted/40 text-muted-foreground', className)}>
        <ImageOff className="size-4 opacity-60" />
      </div>
    )
  if (isAudio(file.path))
    return (
      <div className={cn('grid place-items-center rounded-md bg-muted/40 text-muted-foreground', className)}>
        <Music className="size-5" />
      </div>
    )
  return (
    <div className={cn('grid place-items-center overflow-hidden rounded-md', checker && 'checker', className)}>
      <img src={fileUrl(file)} alt="" loading="lazy" draggable={false} className="max-h-full max-w-full object-contain [image-rendering:auto]" />
    </div>
  )
}

/** Thumbnail of an element name inside a skin (resolving @2x etc.). */
export function ElementThumb({ skin, name, className }: { skin?: Skin; name: string; className?: string }) {
  const r = resolveImage(skin, name) ?? resolveImage(skin, `${name}-0`)
  return <Thumb file={r?.file} className={className} />
}

/** A little stacked "cover" for a skin: hit circle + overlay + a mania note. */
export function SkinCover({ skin, className }: { skin: Skin; className?: string }) {
  const circle = resolveImage(skin, 'hitcircle')
  const overlay = resolveImage(skin, 'hitcircleoverlay')
  const firstImage = [...skin.files.values()].find((f) => /\.(png|jpe?g)$/i.test(f.path))
  const any = circle ?? resolveImage(skin, 'mania-note1') ?? resolveImage(skin, 'cursor') ?? (firstImage ? { file: firstImage, scale: 1 } : undefined)
  return (
    <div className={cn('relative grid place-items-center overflow-hidden rounded-lg bg-black/30', className)}>
      {any ? <img src={fileUrl(any.file)} alt="" className="absolute inset-1 m-auto max-h-[85%] max-w-[85%] object-contain" /> : null}
      {circle && overlay ? <img src={fileUrl(overlay.file)} alt="" className="absolute inset-1 m-auto max-h-[85%] max-w-[85%] object-contain" /> : null}
    </div>
  )
}
