import { Component, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'

export class ErrorBoundary extends Component<{ children: ReactNode; label?: string }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="grid h-full place-items-center p-6">
        <div className="max-w-md space-y-3 text-center">
          <div className="font-semibold">Something went wrong{this.props.label ? ` in ${this.props.label}` : ''}.</div>
          <pre className="max-h-40 overflow-auto rounded-lg bg-muted/40 p-3 text-left text-xs text-muted-foreground">{String(this.state.error.message)}</pre>
          <p className="text-sm text-muted-foreground">Your skins are safe. Undo (Ctrl+Z) the last change or try again.</p>
          <Button onClick={() => this.setState({ error: null })}>Try again</Button>
        </div>
      </div>
    )
  }
}
