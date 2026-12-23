// Price Master: FR-08 (#84138) single price records, FR-09 (#84139) bulk import of approved price lists.
import { Tnd_offersService, Tnd_pricemastersService } from '../generated'
import { Currency, OFFER_STATUS, PRICE_STATUS, SOURCE, toChoice } from './choices'
import { bind, fileName, getAllRows, unwrap } from './repo'

type Row = Record<string, unknown>
const asRec = <T,>(rec: Row) => rec as unknown as T
const str = (r: Row, k: string) => (r[k] == null ? '' : String(r[k]))
const num = (r: Row, k: string) => (r[k] == null || r[k] === '' ? 0 : Number(r[k]))
const lookup = (r: Row, k: string) => (r[`_${k}_value`] as string | undefined) || undefined

/** The latest Price Date wins in Budget, so a mistyped future date would beat every real price until then. */
export const FUTURE_PRICE_MSG = "Price Date can't be in the future"

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024

export interface PriceRecord {
  id: string
  /** Governed reference equipment this price belongs to ('' for a manual-line price). */
  refId: string
  /** Project manual line this price belongs to (manual lines have no reference). */
  lineId?: string
  sourceType?: number
  relatedOfferId?: string
  currency?: number
  unitPrice: number
  /** Set together when the unit price was calculated from an amount in the local currency: paidAmount ÷ exchangeRate. */
  paidAmount?: number
  paidCurrency?: number
  exchangeRate?: number
  priceDate: string
  sourceReference: string
  supplier: string
  brand: string
  model: string
  shipping: number
  customs: number
  installation: number
  vat: number
  landed: number
  status?: number
  attachmentName: string
  /** When the record became Approved (ISO). Older records have none; their creation time stands in. */
  approvedOn?: string
  createdOn?: string
  /** Reviewer's note when the record was approved or rejected. */
  reviewComment: string
  /** Last change (the review, for an approved or rejected record). */
  modifiedOn?: string
  modifiedBy: string
}

function toPrice(r: Row): PriceRecord {
  return {
    id: str(r, 'tnd_pricemasterid'),
    refId: lookup(r, 'tnd_deptequipref') ?? '',
    lineId: lookup(r, 'tnd_manualline'),
    sourceType: toChoice(r.tnd_sourcetype),
    relatedOfferId: lookup(r, 'tnd_relatedoffer'),
    currency: toChoice(r.tnd_currency),
    unitPrice: num(r, 'tnd_unitprice'),
    paidAmount: num(r, 'tnd_paidamount') || undefined,
    paidCurrency: toChoice(r.tnd_paidcurrency),
    exchangeRate: num(r, 'tnd_exchangerate') || undefined,
    priceDate: str(r, 'tnd_pricedate').slice(0, 10),
    sourceReference: str(r, 'tnd_sourcereference'),
    supplier: str(r, 'tnd_supplier'),
    brand: str(r, 'tnd_brand'),
    model: str(r, 'tnd_model'),
    shipping: num(r, 'tnd_shippingcost'),
    customs: num(r, 'tnd_customscost'),
    installation: num(r, 'tnd_installationcost'),
    vat: num(r, 'tnd_vatcost'),
    landed: num(r, 'tnd_landedunitcost'),
    status: toChoice(r.tnd_status),
    attachmentName: fileName(r, 'tnd_attachment_name'),
    approvedOn: str(r, 'tnd_approvedon') || undefined,
    createdOn: str(r, 'createdon') || undefined,
    reviewComment: str(r, 'tnd_reviewcomment'),
    modifiedOn: str(r, 'modifiedon') || undefined,
    modifiedBy: str(r, 'modifiedbyname'),
  }
}

export async function listPrices(): Promise<PriceRecord[]> {
  const rows = unwrap(await getAllRows(Tnd_pricemastersService, { filter: 'statecode eq 0', orderBy: ['tnd_pricedate desc'] }), 'Load Price Master')
  return rows.map((x) => toPrice(x as unknown as Row))
}

/** When a price became usable by Budget: its Approved On, else (older records) when it was created. */
export const approvedAt = (p: Pick<PriceRecord, 'approvedOn' | 'createdOn'>) => p.approvedOn || p.createdOn || ''

/** True when the price was approved at or before the lock, so a frozen Budget may use it. */
export const withinLock = (p: Pick<PriceRecord, 'approvedOn' | 'createdOn'>, lockDate?: string) => {
  if (!lockDate) return true
  const at = Date.parse(approvedAt(p))
  return Number.isFinite(at) && at <= Date.parse(lockDate)
}

/**
 * SRS 6.4: the most recent Price Date among Approved records for a reference wins.
 * With a lockDate (project marked Done), prices approved after it are ignored, so Price Master changes
 * no longer move that project's Budget.
 */
export function latestApproved(prices: PriceRecord[], refId: string | undefined, lockDate?: string): PriceRecord | undefined {
  return refId ? pickLatest(prices, (p) => p.refId === refId, lockDate) : undefined
}

/** The price a planned line uses: its reference's price, or for a manual line its own price. */
export const priceForLine = (prices: PriceRecord[], line: { id: string; refId?: string }, lockDate?: string) =>
  line.refId ? latestApproved(prices, line.refId, lockDate) : pickLatest(prices, (p) => p.lineId === line.id, lockDate)

function pickLatest(prices: PriceRecord[], match: (p: PriceRecord) => boolean, lockDate?: string): PriceRecord | undefined {
  let best: PriceRecord | undefined
  for (const p of prices) {
    if (!match(p) || p.status !== PRICE_STATUS.Approved || !withinLock(p, lockDate)) continue
    // Same Price Date: the most recently approved wins (then id), so every screen picks the same record.
    if (!best || p.priceDate > best.priceDate
      || (p.priceDate === best.priceDate && (approvedAt(p) > approvedAt(best) || (approvedAt(p) === approvedAt(best) && p.id > best.id)))) best = p
  }
  return best
}

/** Landed Unit Cost = Unit Price + cost components (SRS 6.4). */
export const landedCost = (p: Pick<PriceRecord, 'unitPrice' | 'shipping' | 'customs' | 'installation' | 'vat'>) =>
  Math.round((p.unitPrice + p.shipping + p.customs + p.installation + p.vat) * 100) / 100

export function money(amount: number, currency?: number): string {
  const c = currency != null ? Currency[currency] ?? '' : ''
  return `${c ? `${c} ` : ''}${amount.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
}

/* ---------- offers (read only here; created in Offers & Evaluation) ---------- */

export interface OfferRef { id: string; name: string; supplier: string; refId?: string; status?: number }

export async function listOffers(): Promise<OfferRef[]> {
  const rows = unwrap(await getAllRows(Tnd_offersService, {
    select: ['tnd_offerid', 'tnd_name', 'tnd_supplier', '_tnd_deptequipref_value', 'tnd_status'], filter: 'statecode eq 0', orderBy: ['tnd_name asc'],
  }), 'Load offers')
  return rows.map((x) => {
    const r = x as unknown as Row
    return { id: str(r, 'tnd_offerid'), name: str(r, 'tnd_name'), supplier: str(r, 'tnd_supplier'), refId: lookup(r, 'tnd_deptequipref'), status: toChoice(r.tnd_status) }
  })
}

export const isOfferSource = (s?: number) => s === SOURCE.SupplyChainOffer || s === SOURCE.CommercialOffer

/**
 * FR-08: a Purchase Order, or a price taken from an already-approved offer, is Approved immediately;
 * everything else is Pending Approval evidence only.
 */
export function statusFor(sourceType: number | undefined, offer?: OfferRef): number {
  if (sourceType === SOURCE.PurchaseOrder) return PRICE_STATUS.Approved
  if (isOfferSource(sourceType) && offer?.status === OFFER_STATUS.Approved) return PRICE_STATUS.Approved
  return PRICE_STATUS.Pending
}

/* ---------- writes ---------- */

export interface PriceInput {
  /** Exactly one of refId (reference equipment) or lineId (manual line). */
  refId?: string
  lineId?: string
  refCode: string
  sourceType: number
  relatedOfferId?: string
  currency: number
  unitPrice: number
  /** Set together when the unit price was calculated from an amount in the local currency: paidAmount ÷ exchangeRate. */
  paidAmount?: number
  paidCurrency?: number
  exchangeRate?: number
  priceDate: string
  sourceReference: string
  supplier: string
  brand: string
  model: string
  shipping: number
  customs: number
  installation: number
  vat: number
  status: number
}

function body(i: PriceInput): Row {
  const rec: Row = {
    tnd_name: [i.refCode, i.supplier.trim(), i.priceDate].filter(Boolean).join(' · ').slice(0, 200),
    tnd_sourcetype: i.sourceType, tnd_currency: i.currency, tnd_unitprice: i.unitPrice, tnd_pricedate: i.priceDate,
    tnd_sourcereference: i.sourceReference.trim(), tnd_supplier: i.supplier.trim(), tnd_brand: i.brand.trim(), tnd_model: i.model.trim(),
    tnd_shippingcost: i.shipping, tnd_customscost: i.customs, tnd_installationcost: i.installation, tnd_vatcost: i.vat,
    tnd_landedunitcost: landedCost(i), tnd_status: i.status,
  }
  if (i.paidAmount && i.exchangeRate) { rec.tnd_paidamount = i.paidAmount; rec.tnd_paidcurrency = i.paidCurrency; rec.tnd_exchangerate = i.exchangeRate }
  if (i.refId) rec['tnd_DeptEquipRef@odata.bind'] = bind('tnd_deptequiprefs', i.refId)
  if (i.lineId) rec['tnd_ManualLine@odata.bind'] = bind('tnd_roomequipmentlines', i.lineId)
  if (i.status === PRICE_STATUS.Approved) rec.tnd_approvedon = new Date().toISOString()
  if (i.relatedOfferId) rec['tnd_RelatedOffer@odata.bind'] = bind('tnd_offers', i.relatedOfferId)
  return rec
}

export async function createPrice(i: PriceInput, attachment?: File): Promise<PriceRecord> {
  if (!i.refId === !i.lineId) throw new Error('Choose the reference equipment or the manual line this price is for')
  if (attachment && attachment.size > MAX_ATTACHMENT_BYTES) throw new Error('Attachment exceeds the 10 MB limit')
  const rec = body(i)
  const created = unwrap(await Tnd_pricemastersService.create(asRec(rec)), 'Save price record')
  const id = created.tnd_pricemasterid
  if (attachment) {
    const up = await Tnd_pricemastersService.upload(id, 'tnd_attachment', attachment, attachment.name)
    if (!up.success) {
      // Don't keep a price record that lost its evidence.
      await Tnd_pricemastersService.delete(id).catch(() => undefined)
      unwrap(up, 'Upload attachment')
    }
  }
  return {
    id, refId: i.refId ?? '', lineId: i.lineId, sourceType: i.sourceType, relatedOfferId: i.relatedOfferId, currency: i.currency, unitPrice: i.unitPrice,
    paidAmount: i.paidAmount, paidCurrency: i.paidCurrency, exchangeRate: i.exchangeRate, priceDate: i.priceDate, sourceReference: i.sourceReference.trim(), supplier: i.supplier.trim(), brand: i.brand.trim(), model: i.model.trim(),
    shipping: i.shipping, customs: i.customs, installation: i.installation, vat: i.vat, landed: landedCost(i), status: i.status,
    attachmentName: attachment?.name ?? '',
    approvedOn: rec.tnd_approvedon as string | undefined, createdOn: new Date().toISOString(),
    reviewComment: '', modifiedBy: '',
  }
}

export const REJECT_COMMENT_MSG = 'Enter a comment explaining why the price is rejected'

/** Biomedical review of a pending evidence row: Approve (comment optional) or Reject (comment required). */
export async function reviewPrice(id: string, decision: 'approve' | 'reject', comment: string): Promise<{ status: number; approvedOn?: string; reviewComment: string; modifiedOn: string }> {
  const note = comment.trim()
  if (decision === 'reject' && !note) throw new Error(REJECT_COMMENT_MSG)
  const now = new Date().toISOString()
  const status = decision === 'approve' ? PRICE_STATUS.Approved : PRICE_STATUS.Rejected
  const rec: Row = { tnd_status: status, tnd_reviewcomment: note || null }
  if (decision === 'approve') rec.tnd_approvedon = now
  unwrap(await Tnd_pricemastersService.update(id, asRec(rec)), decision === 'approve' ? 'Approve price' : 'Reject price')
  return { status, approvedOn: decision === 'approve' ? now : undefined, reviewComment: note, modifiedOn: now }
}
