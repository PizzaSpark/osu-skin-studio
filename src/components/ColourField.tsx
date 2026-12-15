import { useEffect, useState } from 'react'
import { Input } from '@/components/ui/input'
import { PALETTE } from '@/lib/image'
import { cn } from '@/lib/utils'

/** Colour swatch + native colour picker + hex text field. */
export function ColourField({ value, onChange, className }: { value: string; onChange: (hex: string) => void; className?: string }) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <label className="relative size-8 shrink-0 cursor-pointer overflow-hidden rounded-md ring-1 ring-white/15" style={{ background: value }}>
        <input type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff'} onChange={(e) => onChange(e.target.value.toUpperCase())} className="absolute inset-0 cursor-pointer opacity-0" aria-label="Pick colour" />
      </label>
      <Input
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          const v = e.target.value.trim()
          if (/^#?[0-9a-f]{6}$/i.test(v)) onChange((v.startsWith('#') ? v : '#' + v).toUpperCase())
        }}
        className="h-8 w-28 font-mono text-xs uppercase"
      />
    </div>
  )
}

export function Swatches({ onPick, className }: { onPick: (hex: string) => void; className?: string }) {
  return (
    <div className={cn('flex flex-wrap gap-1.5', className)}>
      {PALETTE.map((p) => (
        <button key={p.hex} title={`${p.name} ${p.hex}`} onClick={() => onPick(p.hex)} className="group flex items-center gap-1.5 rounded-full bg-muted/50 py-0.5 pl-0.5 pr-2 text-[11px] ring-1 ring-white/10 transition hover:bg-muted">
          <span className="size-4 rounded-full ring-1 ring-white/20" style={{ background: p.hex }} />
          {p.name}
        </button>
      ))}
    </div>
  )
}
