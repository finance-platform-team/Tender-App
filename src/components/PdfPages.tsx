import { useEffect, useRef, useState } from 'react'

/**
 * Draws every page of a PDF onto canvases with pdf.js. Used because the browser's own PDF viewer
 * does not run inside the Power Apps player's sandboxed frame. pdf.js is loaded only when needed.
 */
export function PdfPages({ url }: { url: string }) {
  const host = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')

  useEffect(() => {
    let cancelled = false
    const el = host.current
    if (!el) return
    ;(async () => {
      try {
        const pdfjs = await import('pdfjs-dist')
        const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default
        const doc = await pdfjs.getDocument(url).promise
        const width = Math.max(320, el.clientWidth - 32)
        const ratio = window.devicePixelRatio || 1
        for (let n = 1; n <= doc.numPages && !cancelled; n++) {
          const page = await doc.getPage(n)
          const base = page.getViewport({ scale: 1 })
          const vp = page.getViewport({ scale: (width / base.width) * ratio })
          const canvas = document.createElement('canvas')
          canvas.width = vp.width
          canvas.height = vp.height
          canvas.style.width = `${vp.width / ratio}px`
          canvas.className = 'pdf-page'
          el.appendChild(canvas)
          await page.render({ canvasContext: canvas.getContext('2d')!, viewport: vp }).promise
          if (n === 1 && !cancelled) setState('ready')
        }
        void doc.destroy()
      } catch {
        if (!cancelled) setState('error')
      }
    })()
    return () => { cancelled = true; el.replaceChildren() }
  }, [url])

  return (
    <div className="pdf-scroll">
      {state === 'loading' && <div className="pdf-msg">Loading PDF…</div>}
      {state === 'error' && <div className="pdf-msg">This PDF can't be shown here. Use Download to open it.</div>}
      <div ref={host} className="pdf-pages" />
    </div>
  )
}
