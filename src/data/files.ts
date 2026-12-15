import { getClient } from '@microsoft/power-apps/data'
import { dataSourcesInfo } from '../../.power/schemas/appschemas/dataSourcesInfo'
import { unwrap } from './repo'

const client = getClient(dataSourcesInfo)

const TYPES: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  txt: 'text/plain', csv: 'text/csv',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}
const PREVIEW: Record<string, StoredFile['preview']> = {
  pdf: 'pdf', txt: 'text', png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', webp: 'image',
}

export interface StoredFile {
  name: string
  url: string
  /** How the in-app viewer shows it; undefined = download only. */
  preview?: 'pdf' | 'text' | 'image'
}

/**
 * Reads a file stored in a Dataverse file column. The caller must revokeStoredFile() when done.
 * Note: it isn't opened in a new browser tab: in the Power Apps player a tab opened on click
 * stops the host answering this call, and one opened after it is blocked as a popup.
 * PDFs are drawn with pdf.js (see PdfPages): the browser PDF viewer won't run in the player's sandbox.
 */
export async function fetchStoredFile(table: string, id: string, column: string, fileName: string): Promise<StoredFile> {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? ''
  const bytes = unwrap(await client.downloadFileFromRecord(table, id, column), 'Open file')
  const blob = new Blob([bytes as BlobPart], { type: TYPES[ext] ?? 'application/octet-stream' })
  return { name: fileName, url: URL.createObjectURL(blob), preview: PREVIEW[ext] }
}

export function revokeStoredFile(f: StoredFile) {
  URL.revokeObjectURL(f.url)
}

/** Saves a fetched file with its original name. */
export function saveStoredFile(f: StoredFile) {
  const a = document.createElement('a')
  a.href = f.url
  a.download = f.name.replace(/[<>:"/\\|?*]/g, '_')
  document.body.appendChild(a)
  a.click()
  a.remove()
}
