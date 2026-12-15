type PdfJs = typeof import('pdfjs-dist')
let pdfjsLoad: Promise<PdfJs> | undefined

/** Loads pdf.js once; call early (e.g. when a PDF is listed) so it is ready by the time a file opens. */
export function preloadPdfJs(): Promise<PdfJs> {
  pdfjsLoad ??= Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]).then(([pdfjs, worker]) => {
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default
    return pdfjs
  })
  return pdfjsLoad
}
