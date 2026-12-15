import { useEffect, useRef, useState } from 'react'
import { preloadPdfJs } from '../data/pdfjs'

/**
 * Draws a PDF with pdf.js, because the browser PDF viewer does not run inside the Power Apps
 * player's sandboxed frame. Page 1 is drawn at once; other pages when scrolled near.
 */
export function PdfPages({ bytes }: { bytes: Uint8Array }) {
  const host = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')

  useEffect(() => {
    let cancelled = false
    let observer: IntersectionObserver | undefined
    let destroy: (() => void) | undefined
    const el = host.current
    if (!el) return
    ;(async () => {
      try {
        const pdfjs = await preloadPdfJs()
        // pdf.js takes ownership of the buffer it is given, so pass a copy.
        const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise
        destroy = () => void doc.destroy()
        if (cancelled) return destroy()
        const width = Math.max(320, el.clientWidth - 32)
        const ratio = Math.min(window.devicePixelRatio || 1, 1.5)
        const first = await doc.getPage(1)
        const base = first.getViewport({ scale: 1 })
        const scale = width / base.width
        const draw = async (n: number, canvas: HTMLCanvasElement) => {
          const page = n === 1 ? first : await doc.getPage(n)
          const vp = page.getViewport({ scale: scale * ratio })
          canvas.width = vp.width
          canvas.height = vp.height
          await page.render({ canvasContext: canvas.getContext('2d')!, viewport: vp }).promise
        }
        observer = new IntersectionObserver((entries) => {
          for (const e of entries) {
            if (!e.isIntersecting) continue
            const c = e.target as HTMLCanvasElement
            observer?.unobserve(c)
            void draw(Number(c.dataset.page), c).catch(() => undefined)
          }
        }, { root: el.parentElement, rootMargin: '600px 0px' })
        for (let n = 1; n <= doc.numPages; n++) {
          const canvas = document.createElement('canvas')
          canvas.className = 'pdf-page'
          canvas.dataset.page = String(n)
          // Reserve the page size before it is drawn so scrolling is stable.
          canvas.style.width = `${base.width * scale}px`
          canvas.style.aspectRatio = `${base.width} / ${base.height}`
          el.appendChild(canvas)
          if (n === 1) await draw(1, canvas)
          else observer.observe(canvas)
        }
        if (!cancelled) setState('ready')
      } catch {
        if (!cancelled) setState('error')
      }
    })()
    return () => { cancelled = true; observer?.disconnect(); destroy?.(); el.replaceChildren() }
  }, [bytes])

  return (
    <div className="pdf-scroll">
      {state === 'loading' && <div className="pdf-msg">Loading PDF…</div>}
      {state === 'error' && <div className="pdf-msg">This PDF can't be shown here. Use Download to open it.</div>}
      <div ref={host} className="pdf-pages" />
    </div>
  )
}

/** Draws an image on a canvas (no blob: URL, which the published player blocks for images). */
export function ImageCanvas({ blob, name }: { blob: Blob; name: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    let bmp: ImageBitmap | undefined
    createImageBitmap(blob).then((b) => {
      bmp = b
      const c = ref.current
      if (!c) return
      c.width = b.width
      c.height = b.height
      c.getContext('2d')!.drawImage(b, 0, 0)
    }).catch(() => setError(true))
    return () => bmp?.close()
  }, [blob])
  return error
    ? <div className="pdf-msg">This image can't be shown here. Use Download to open it.</div>
    : <canvas ref={ref} className="image-canvas" role="img" aria-label={name} />
}
