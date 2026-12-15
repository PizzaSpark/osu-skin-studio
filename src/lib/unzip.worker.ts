// Unzips an archive off the main thread and reports progress, so the UI stays smooth.
import JSZip from 'jszip'

export type UnzipMessage =
  | { type: 'indexed'; total: number }
  | { type: 'progress'; done: number; total: number }
  | { type: 'done'; entries: { name: string; data: Uint8Array }[] }
  | { type: 'error'; message: string }

const post = (m: UnzipMessage, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer)

self.onmessage = async (e: MessageEvent<{ buf: ArrayBuffer }>) => {
  try {
    const zip = await JSZip.loadAsync(e.data.buf)
    const files = Object.values(zip.files).filter((f) => !f.dir)
    post({ type: 'indexed', total: files.length })
    const entries: { name: string; data: Uint8Array }[] = []
    let lastPost = 0
    for (let i = 0; i < files.length; i++) {
      entries.push({ name: files[i].name, data: await files[i].async('uint8array') })
      const now = performance.now()
      if (now - lastPost > 30 || i === files.length - 1) {
        lastPost = now
        post({ type: 'progress', done: i + 1, total: files.length })
      }
    }
    // Transfer (not copy) each file's bytes; give every file its own buffer first if needed.
    const transfer = new Set<ArrayBuffer>()
    for (const x of entries) {
      if (x.data.byteOffset !== 0 || x.data.byteLength !== x.data.buffer.byteLength || transfer.has(x.data.buffer as ArrayBuffer)) x.data = x.data.slice()
      transfer.add(x.data.buffer as ArrayBuffer)
    }
    post({ type: 'done', entries }, [...transfer])
  } catch (err) {
    post({ type: 'error', message: String((err as Error)?.message ?? err) })
  }
}
