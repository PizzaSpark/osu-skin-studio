import { useMemo } from 'react'
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react'
import { ScrollArea } from '@/components/ui/scroll-area'
import { validate, type Issue } from '@/lib/validate'
import { deleteKey, maniaSection } from '@/lib/ini'
import { editIni } from '@/lib/skin'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import { useActive, useStore } from '@/lib/store'
import { cn } from '@/lib/utils'

export function useIssues(): Issue[] {
  const skin = useActive()
  return useMemo(() => (skin ? validate(skin) : []), [skin])
}

const ICON = { error: AlertCircle, warning: AlertTriangle, info: Info }
const TONE = {
  error: 'border-destructive/50 bg-destructive/10 text-destructive',
  warning: 'border-amber-400/40 bg-amber-400/10 text-amber-300',
  info: 'border-sky-400/30 bg-sky-400/5 text-sky-300',
}

export function CheckPanel() {
  const issues = useIssues()
  const setTab = useStore((s) => s.setTab)
  const skin = useActive()
  const fixable = issues.filter((i) => i.fallback)
  const fix = (list: Issue[]) => {
    if (!skin) return
    useStore.getState().update(
      editIni(skin, (d) => {
        for (const i of list) {
          const s = i.keys ? maniaSection(d, i.keys) : undefined
          if (s && i.key) deleteKey(s, i.key)
        }
      }),
    )
    toast.success(`Fixed ${list.length} reference${list.length === 1 ? '' : 's'}`, { description: 'They now use the skin\'s default mania images. Undo with Ctrl+Z.' })
  }
  const errors = issues.filter((i) => i.severity === 'error').length
  const warnings = issues.filter((i) => i.severity === 'warning').length
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex items-center gap-3 rounded-xl border bg-card p-4">
        {errors ? <AlertCircle className="size-8 text-destructive" /> : warnings ? <AlertTriangle className="size-8 text-amber-300" /> : <CheckCircle2 className="size-8 text-emerald-400" />}
        <div>
          <div className="font-semibold">{errors ? `${errors} problem${errors > 1 ? 's' : ''} lazer will show as missing elements` : warnings ? 'Mostly fine' : 'Looks good for lazer'}</div>
          <div className="text-sm text-muted-foreground">
            {errors} error{errors === 1 ? '' : 's'} · {warnings} warning{warnings === 1 ? '' : 's'} · checks skin.ini image references, mania key textures, fonts and file-name case clashes.
          </div>
        </div>
        {fixable.length > 1 && (
          <Button className="ml-auto" onClick={() => fix(fixable)}>
            Fix {fixable.length} with defaults
          </Button>
        )}
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <ul className="space-y-2 pb-4 pr-3">
          {issues.map((i, n) => {
            const Icon = ICON[i.severity]
            return (
              <li key={n} className={cn('flex gap-3 rounded-lg border p-3', TONE[i.severity])}>
                <Icon className="mt-0.5 size-4 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-foreground">{i.title}</div>
                  <div className="text-xs text-muted-foreground">{i.detail}</div>
                </div>
                {i.fallback ? (
                  <Button size="sm" variant="secondary" className="self-center" onClick={() => fix([i])} title={`Remove ${i.key} so lazer uses ${i.fallback}`}>
                    Use {i.fallback}
                  </Button>
                ) : i.section && (
                  <button className="self-center text-xs font-medium text-primary hover:underline" onClick={() => setTab('settings')}>
                    Fix in settings
                  </button>
                )}
              </li>
            )
          })}
          {!issues.length && <li className="py-10 text-center text-sm text-muted-foreground">No issues found.</li>}
        </ul>
      </ScrollArea>
    </div>
  )
}
