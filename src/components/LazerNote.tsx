import { useState } from 'react'
import { Images, Loader2, Sparkles } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { argonPreviewSkin } from '@/lib/argon'
import { LAZER_BASE_NAMES, lazerBase, type Skin } from '@/lib/skin'
import { useStore } from '@/lib/store'

/** Explains what a lazer-drawn skin (skininfo.json naming ArgonSkin etc.) can and can't change. */
export function LazerNote({ skin, context }: { skin: Skin | undefined; context: 'assets' | 'mixer' }) {
  const base = lazerBase(skin)
  const [busy, setBusy] = useState(false)
  if (!skin || !base) return null
  const canConvert = base === 'argon' || base === 'argon-pro'

  async function convert() {
    if (!skin || !canConvert) return
    setBusy(true)
    try {
      const images = await argonPreviewSkin(skin, base as 'argon' | 'argon-pro')
      useStore.getState().updateById(skin.id, { ...images, id: skin.id, name: skin.name })
      toast.success('Now an image skin', { description: 'Every part is a normal image you can recolour, replace or mix. Undo brings the lazer-drawn version back.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Alert className="min-w-0 shrink-0 border-primary/40 bg-primary/5">
      <Sparkles className="text-primary" />
      <AlertTitle>lazer draws this skin itself ({LAZER_BASE_NAMES[base]})</AlertTitle>
      <AlertDescription className="min-w-0 space-y-2">
        <p>
          {context === 'mixer'
            ? 'As a base, it keeps lazer’s own look: images mixed into it are ignored by lazer, but hitsounds and combo colours carry over.'
            : 'Its gameplay, spinner and HUD come from lazer’s code, so images added here are ignored. You can change its combo colours (Settings) and hitsounds (add or swap them here).'}{' '}
          The preview shows a close rebuild.
        </p>
        {canConvert && (
          <Button size="sm" variant="outline" onClick={convert} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <Images />} Turn into an image skin
          </Button>
        )}
      </AlertDescription>
    </Alert>
  )
}
