// Display labels for the Dataverse choice columns, keyed by option value.
// Values match the global choices in the Tender solution (SRS §6.2).

export type ChoiceMap = Record<number, string>

export const Country: ChoiceMap = { 932100000: 'Egypt', 932100001: 'Saudi Arabia', 932100002: 'United Arab Emirates', 932100003: 'Other' }
export const Currency: ChoiceMap = { 932100000: 'EGP', 932100001: 'USD', 932100002: 'SAR', 932100003: 'AED' }

/** Currency people pay in, from the project's region (KSA, UAE…) or stored country. Egypt when neither is known. */
export function localCurrency(region = ''): number {
  if (/ksa|saudi/i.test(region)) return 932100002
  if (/uae|emirates/i.test(region)) return 932100003
  return 932100000
}
export const ProjectType: ChoiceMap = { 932100000: 'New Hospital', 932100001: 'Expansion', 932100002: 'Renovation', 932100003: 'Replacement', 932100004: 'Clinic' }
/** Project approval: Pending until the setup is Done. Only these two are offered. */
export const ApprovalStatus: ChoiceMap = { 932100000: 'Pending', 932100002: 'Done' }
export const DesignIntakeMode: ChoiceMap = { 932100000: 'Start with Design Intake', 932100001: 'Upload Design Later' }
export const QuantityBasis: ChoiceMap = { 932100000: 'Fixed', 932100001: 'Per Bed', 932100002: 'Per Room' }
export const Essentiality: ChoiceMap = { 932100000: 'Essential', 932100001: 'Optional' }
export const EquipmentType: ChoiceMap = {
  932100000: 'Medical Device', 932100001: 'Patient Bed', 932100002: 'Accessory', 932100003: 'Furniture',
  932100004: 'Flowmeter', 932100005: 'Gas Outlet', 932100006: 'Pendant',
}

export const PriceSourceType: ChoiceMap = { 932100000: 'Purchase Order', 932100001: 'Market Benchmark', 932100002: 'Supply Chain Offer', 932100003: 'Commercial Offer' }
/** Sources a user may pick when entering a price by hand. Offer sources are set only by the system, when Biomedical approves an offer. */
export const ManualPriceSource: ChoiceMap = { 932100000: 'Purchase Order', 932100001: 'Market Benchmark' }
export const PriceStatus: ChoiceMap = { 932100000: 'Approved', 932100001: 'Pending Approval', 932100002: 'Rejected' }
export const OfferStatus: ChoiceMap = { 932100000: 'Pending Biomedical Evaluation', 932100001: 'Approved', 932100002: 'Rejected', 932100003: 'Pending Clarification' }

export const SOURCE = { PurchaseOrder: 932100000, MarketBenchmark: 932100001, SupplyChainOffer: 932100002, CommercialOffer: 932100003 } as const
/** Rejected: reviewed and refused; kept in history only, never used by Budget. */
export const PRICE_STATUS = { Approved: 932100000, Pending: 932100001, Rejected: 932100002 } as const
/** Clarification: Biomedical is waiting on the supplier; no Budget, ranking or Price Master effect until it is decided. */
export const OFFER_STATUS = { Pending: 932100000, Approved: 932100001, Rejected: 932100002, Clarification: 932100003 } as const

export const APPROVAL = { Pending: 932100000, Done: 932100002 } as const
export const isDone = (v?: number | null) => v === APPROVAL.Done
/** Any other stored value (none, or the retired Pending Approval / Returned for Revision) reads as Pending. */
export const approvalLabel = (v?: number | null) => (isDone(v) ? 'Done' : 'Pending')
/** The price lock in force: only a Done project's Budget is frozen. */
export const activeLock = (p: { approvalStatus?: number; priceLockDate?: string }) => (isDone(p.approvalStatus) ? p.priceLockDate : undefined)
export const BASIS = { Fixed: 932100000, PerBed: 932100001, PerRoom: 932100002 } as const

/** Today in the user's own time zone (YYYY-MM-DD); toISOString would still say yesterday after midnight. */
export const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function label(map: ChoiceMap, value: number | undefined | null): string {
  return value == null ? '' : map[value] ?? String(value)
}

export function options(map: ChoiceMap): { value: number; label: string }[] {
  return Object.entries(map).map(([v, l]) => ({ value: Number(v), label: l }))
}

/** Choice values come back from the SDK as numbers or numeric strings. */
export function toChoice(v: unknown): number | undefined {
  if (v == null || v === '') return undefined
  const n = Number(v)
  return Number.isFinite(n) ? n : undefined
}
