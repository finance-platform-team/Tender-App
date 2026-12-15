import { getClient } from '@microsoft/power-apps/data'
import { dataSourcesInfo } from '../../.power/schemas/appschemas/dataSourcesInfo'
import { unwrap } from './repo'

const client = getClient(dataSourcesInfo)

const TYPES: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  bmp: 'image/bmp', txt: 'text/plain', csv: 'text/csv',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}
const PREVIEW: Record<string, StoredFile['preview']> = {
  pdf: 'pdf', png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image', bmp: 'image',
}

export interface StoredFile {
  name: string
  bytes: Uint8Array
  blob: Blob
  /** How the in-app viewer shows it; undefined = download only. */
  preview?: 'pdf' | 'image'
}

export const previewKind = (fileName: string) => PREVIEW[fileName.split('.').pop()?.toLowerCase() ?? '']

/**
 * Reads a file stored in a Dataverse file column.
 * Not opened in a new tab: in the Power Apps player a tab opened on click stops the host
 * answering this call, and one opened after it is blocked as a popup. The viewer also avoids
 * blob: URLs, which the published player's content policy blocks for images.
 */
export function fetchStoredFile(table: string, id: string, column: string, fileName: string): Promise<StoredFile> {
  const key = `${table}/${id}/${column}`
  const hit = cache.get(key)
  if (hit) return hit
  const ext = fileName.split('.').pop()?.toLowerCase() ?? ''
  const load = client.downloadFileFromRecord(table, id, column).then((r) => {
    const bytes = unwrap(r, 'Open file')
    const blob = new Blob([bytes as BlobPart], { type: TYPES[ext] ?? 'application/octet-stream' })
    return { name: fileName, bytes, blob, preview: PREVIEW[ext] } as StoredFile
  })
  cache.set(key, load)
  load.catch(() => cache.delete(key))
  // Keep the last few files only.
  while (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value!)
  return load
}

/**
 * Files already opened this session. Dataverse file downloads can be slow (tens of seconds
 * for a few hundred KB in some environments), so a second open is served from memory.
 */
const cache = new Map<string, Promise<StoredFile>>()
const MAX_CACHED = 10

/** Saves a fetched file with its original name (downloads are allowed by the player). */
export function saveStoredFile(f: StoredFile) {
  const url = URL.createObjectURL(f.blob)
  const a = document.createElement('a')
  a.href = url
  a.download = f.name.replace(/[<>:"/\\|?*]/g, '_')
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
