import type { UnzipMessage } from './unzip.worker'
import { loadZip, skinFromEntries, type Skin } from './skin'

export interface UnzipProgress {
  onIndexed?: (total: number) => void
  onProgress?: (done: number, total: number) => void
}

/** Load a .osk/.zip in a Web Worker (falls back to the main thread). */
export function loadZipInWorker(buf: ArrayBuffer, name: string, p: UnzipProgress = {}): Promise<Skin> {
  if (typeof Worker === 'undefined') return loadZip(buf, name)
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./unzip.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (e: MessageEvent<UnzipMessage>) => {
      const m = e.data
      if (m.type === 'indexed') p.onIndexed?.(m.total)
      else if (m.type === 'progress') p.onProgress?.(m.done, m.total)
      else if (m.type === 'done') {
        w.terminate()
        resolve(skinFromEntries(m.entries, name))
      } else {
        w.terminate()
        reject(new Error(m.message))
      }
    }
    w.onerror = (e) => {
      w.terminate()
      reject(new Error(e.message || 'Could not unzip'))
    }
    w.postMessage({ buf }, [buf])
  })
}
