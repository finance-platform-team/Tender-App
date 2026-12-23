// Offers & Evaluation: FR-11 (#84140) submit offer, FR-12a (#84763) mandatory gate, FR-12b (#81277) full evaluation & ranking.
import { getContext } from '@microsoft/power-apps/app'
import {
  RolesService, SystemusersService, Tnd_evaluationcriterionsService, Tnd_offerevaluationscoresService, Tnd_offerevaluationsService, Tnd_offersService,
  Tnd_pricemastersService,
} from '../generated'
import { OFFER_STATUS, PRICE_STATUS, SOURCE, toChoice, today } from './choices'
import { bind, fileName, getAllRows, unwrap } from './repo'
import { rateFor, type FxRate } from './fxRates'
import { createPrice, type PriceRecord } from './prices'

type Row = Record<string, unknown>
const asRec = <T,>(rec: Row) => rec as unknown as T
const str = (r: Row, k: string) => (r[k] == null ? '' : String(r[k]))
const num = (r: Row, k: string) => (r[k] == null || r[k] === '' ? undefined : Number(r[k]))
const lookup = (r: Row, k: string) => (r[`_${k}_value`] as string | undefined) || undefined

/* ---------- choices ---------- */

export const OFFER_FOR = { Project: 932100000, Capex: 932100001 } as const
export const OfferFor = { 932100000: 'Project equipment', 932100001: 'CAPEX replacement plan' } as Record<number, string>
export const TechDocsStatus = { 932100000: 'Received', 932100001: 'Incomplete' } as Record<number, string>
export const ROLE = { SupplyChain: 932100000, Commercial: 932100001 } as const
export const SubmittedByRole = { 932100000: 'Supply Chain', 932100001: 'Commercial' } as Record<number, string>
export const DECISION = { PendingGate: 932100000, Stage1Passed: 932100001, Approved: 932100002, Rejected: 932100003, Clarification: 932100004 } as const
export const Decision = {
  932100000: 'Pending Gate', 932100001: 'Stage 1 Passed · Stage 2 In Progress', 932100002: 'Approved', 932100003: 'Rejected',
  932100004: 'Pending Clarification',
} as Record<number, string>

/* ---------- roles (SRS 2.5: enforced at the point of action) ---------- */

export interface Access {
  roles: string[]
  canSubmit: boolean
  canEvaluate: boolean
  /** Role to stamp on a submitted offer when the user holds exactly one submitting role. */
  submitRole?: number
  note?: string
}

const TENDER = { planner: 'Tender Project Planner', biomed: 'Tender Biomedical Engineer', supply: 'Tender Supply Chain Officer', commercial: 'Tender Commercial Officer' }

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The signed-in user's systemuser id. Some hosts omit systemUserId, so fall back to the Entra object id, then the UPN. */
async function currentUserId(): Promise<string | undefined> {
  const { user } = await getContext()
  if (user.systemUserId && GUID.test(user.systemUserId)) return user.systemUserId
  const filters: string[] = []
  if (user.objectId && GUID.test(user.objectId)) filters.push(`azureactivedirectoryobjectid eq ${user.objectId}`)
  if (user.userPrincipalName) {
    const upn = user.userPrincipalName.replace(/'/g, "''")
    filters.push(`domainname eq '${upn}'`, `internalemailaddress eq '${upn}'`)
  }
  for (const filter of filters) {
    const r = await getAllRows(SystemusersService, { select: ['systemuserid'], filter: `${filter} and isdisabled eq false`, top: 1 })
    const id = r.success ? (r.data?.[0] as unknown as Row | undefined)?.systemuserid : undefined
    if (id) return String(id)
  }
  return undefined
}

export async function loadAccess(): Promise<Access> {
  const userId = await currentUserId()
  if (!userId) return { roles: [], canSubmit: false, canEvaluate: false, note: 'Could not identify your Dataverse user.' }
  const rows = unwrap(await getAllRows(RolesService, {
    select: ['name'], filter: `systemuserroles_association/any(u:u/systemuserid eq ${userId})`,
  }), 'Load your roles')
  const names = [...new Set(rows.map((r) => String((r as unknown as Row).name ?? '').trim()))]
  const tender = names.filter((n) => n.startsWith('Tender '))
  if (!tender.length && names.includes('System Administrator')) {
    return { roles: ['System Administrator'], canSubmit: true, canEvaluate: true, note: 'No Tender role assigned — System Administrator can use every action.' }
  }
  const supply = tender.includes(TENDER.supply)
  const commercial = tender.includes(TENDER.commercial)
  return {
    roles: tender,
    canSubmit: supply || commercial,
    canEvaluate: tender.includes(TENDER.biomed),
    submitRole: supply && !commercial ? ROLE.SupplyChain : commercial && !supply ? ROLE.Commercial : undefined,
    note: tender.length ? undefined : 'No Tender role assigned — read only. Ask an administrator for a Tender security role.',
  }
}

export interface UserRef { id: string; name: string; email: string; businessUnit?: string }

const USER_SELECT = ['systemuserid', 'fullname', 'internalemailaddress', '_businessunitid_value']
const toUserRef = (r: Row): UserRef => ({
  id: str(r, 'systemuserid'), name: str(r, 'fullname'), email: str(r, 'internalemailaddress'),
  businessUnit: str(r, 'businessunitidname') || str(r, '_businessunitid_value@OData.Community.Display.V1.FormattedValue') || undefined,
})

export async function searchUsers(text: string): Promise<UserRef[]> {
  const q = text.trim().replace(/'/g, "''")
  const rows = unwrap(await getAllRows(SystemusersService, {
    select: USER_SELECT,
    filter: `isdisabled eq false and accessmode eq 0${q ? ` and (contains(fullname,'${q}') or contains(internalemailaddress,'${q}'))` : ''}`,
    orderBy: ['fullname asc'], top: 25,
  }), 'Search users')
  return rows.map((x) => toUserRef(x as unknown as Row))
}

/** One user with email and business unit, for an End User saved on an evaluation. */
export async function getUser(id: string): Promise<UserRef> {
  return toUserRef(unwrap(await SystemusersService.get(id, { select: USER_SELECT }), 'Load user') as unknown as Row)
}

/* ---------- offers ---------- */

export interface Offer {
  id: string
  reference: string
  offerFor?: number
  lineId?: string
  capexLine: string
  refId?: string
  supplier: string
  brand: string
  model: string
  currency?: number
  quantity?: number
  unitPrice?: number
  offerDate: string
  techDocs?: number
  submittedByRole?: number
  status?: number
  /** Project equipment offers: the project the line belongs to. */
  projectId?: string
  projectName: string
  /** CAPEX offers: the business unit the replacement is for. */
  businessUnitId?: string
  businessUnitName: string
  attachmentName: string
}

function toOffer(r: Row): Offer {
  return {
    id: str(r, 'tnd_offerid'), reference: str(r, 'tnd_name'), offerFor: toChoice(r.tnd_offerfor),
    lineId: lookup(r, 'tnd_roomequipmentline'), capexLine: str(r, 'tnd_capexplanline'), refId: lookup(r, 'tnd_deptequipref'),
    supplier: str(r, 'tnd_supplier'), brand: str(r, 'tnd_brand'), model: str(r, 'tnd_model'), currency: toChoice(r.tnd_currency),
    quantity: num(r, 'tnd_quantityordered'), unitPrice: num(r, 'tnd_offerunitprice'), offerDate: str(r, 'tnd_offerdate').slice(0, 10),
    techDocs: toChoice(r.tnd_technicaldocumentsstatus), submittedByRole: toChoice(r.tnd_submittedbyrole), status: toChoice(r.tnd_status),
    projectId: lookup(r, 'tnd_project'), projectName: str(r, 'tnd_projectname'),
    businessUnitId: lookup(r, 'tnd_businessunit'), businessUnitName: str(r, 'tnd_businessunitname'), attachmentName: fileName(r, 'tnd_attachment_name'),
  }
}

export async function listAllOffers(): Promise<Offer[]> {
  const rows = unwrap(await getAllRows(Tnd_offersService, { filter: 'statecode eq 0', orderBy: ['createdon desc'] }), 'Load offers')
  return rows.map((x) => toOffer(x as unknown as Row))
}

export interface OfferInput {
  offerFor: number
  projectId?: string
  projectName?: string
  businessUnitId?: string
  businessUnitName?: string
  lineId?: string
  refId?: string
  capexLine: string
  supplier: string
  brand: string
  model: string
  currency?: number
  quantity?: number
  unitPrice?: number
  offerDate: string
  reference: string
  techDocs?: number
  submittedByRole?: number
}

export const MAX_OFFER_FILE_BYTES = 10 * 1024 * 1024

export const REQUIRED_OFFER_MSG = 'Enter Supplier, Currency, Quantity Ordered, Offer Unit Price, Offer Date and Offer Reference to continue'

/** FR-11: saved as "Pending Biomedical Evaluation", which puts it in the Biomedical queue (AC-05). */
export async function submitOffer(i: OfferInput, attachment?: File): Promise<Offer> {
  if (!i.supplier.trim() || i.currency == null || !(Number(i.quantity) > 0) || !(Number(i.unitPrice) > 0) || !i.offerDate || !i.reference.trim()) {
    throw new Error(REQUIRED_OFFER_MSG) // AC-03
  }
  if (!Number.isInteger(Number(i.quantity))) throw new Error('Quantity Ordered must be a whole number')
  if (i.offerDate > today()) throw new Error("Offer Date can't be in the future")
  if (attachment && attachment.size > MAX_OFFER_FILE_BYTES) throw new Error('The document exceeds the 10 MB limit')
  const project = i.offerFor === OFFER_FOR.Project
  const rec: Row = {
    tnd_name: i.reference.trim(), tnd_offerfor: i.offerFor, tnd_supplier: i.supplier.trim(), tnd_brand: i.brand.trim(), tnd_model: i.model.trim(),
    tnd_currency: i.currency, tnd_quantityordered: Number(i.quantity), tnd_offerunitprice: Number(i.unitPrice), tnd_offerdate: i.offerDate,
    tnd_status: OFFER_STATUS.Pending,
    // AC-02: a CAPEX offer links to the CAPEX line and never to a room equipment line.
    tnd_capexplanline: project ? '' : i.capexLine.trim(),
  }
  if (i.techDocs != null) rec.tnd_technicaldocumentsstatus = i.techDocs
  if (i.submittedByRole != null) rec.tnd_submittedbyrole = i.submittedByRole
  if (project && i.lineId) rec['tnd_RoomEquipmentLine@odata.bind'] = bind('tnd_roomequipmentlines', i.lineId)
  if (i.refId) rec['tnd_DeptEquipRef@odata.bind'] = bind('tnd_deptequiprefs', i.refId)
  if (project && i.projectId) rec['tnd_Project@odata.bind'] = bind('tnd_boqprojects', i.projectId)
  if (!project && i.businessUnitId) rec['tnd_BusinessUnit@odata.bind'] = bind('businessunits', i.businessUnitId)
  const r = unwrap(await Tnd_offersService.create(asRec(rec)), 'Submit offer')
  if (attachment) {
    const up = await Tnd_offersService.upload(r.tnd_offerid, 'tnd_attachment', attachment, attachment.name)
    if (!up.success) {
      // Don't keep an offer that lost its document.
      await Tnd_offersService.delete(r.tnd_offerid).catch(() => undefined)
      unwrap(up, 'Upload document')
    }
  }
  return {
    id: r.tnd_offerid, reference: i.reference.trim(), offerFor: i.offerFor, lineId: project ? i.lineId : undefined, capexLine: project ? '' : i.capexLine.trim(),
    refId: i.refId, supplier: i.supplier.trim(), brand: i.brand.trim(), model: i.model.trim(), currency: i.currency, quantity: Number(i.quantity),
    unitPrice: Number(i.unitPrice), offerDate: i.offerDate, techDocs: i.techDocs, submittedByRole: i.submittedByRole, status: OFFER_STATUS.Pending,
    projectId: project ? i.projectId : undefined, projectName: project ? i.projectName ?? '' : '',
    businessUnitId: project ? undefined : i.businessUnitId, businessUnitName: project ? '' : i.businessUnitName ?? '', attachmentName: attachment?.name ?? '',
  }
}

/* ---------- criteria & evaluations ---------- */

export interface Criterion {
  id: string
  name: string
  weight: number
  gate: boolean
  order: number
  options: { label: string; score: number }[]
  naAllowed: boolean
  version: string
}

export async function listCriteria(): Promise<Criterion[]> {
  const rows = unwrap(await getAllRows(Tnd_evaluationcriterionsService, { filter: 'statecode eq 0', orderBy: ['tnd_sortorder asc'] }), 'Load criteria')
  return rows.map((x) => {
    const r = x as unknown as Row
    let options: Criterion['options'] = []
    try { options = JSON.parse(str(r, 'tnd_answeroptions') || '[]') } catch { options = [0, 1, 2, 3, 4, 5].map((s) => ({ label: String(s), score: s })) }
    return {
      id: str(r, 'tnd_evaluationcriterionid'), name: str(r, 'tnd_name'), weight: num(r, 'tnd_weight') ?? 0, gate: r.tnd_ismandatorygate === true,
      order: num(r, 'tnd_sortorder') ?? 0, options, naAllowed: r.tnd_naallowed === true, version: str(r, 'tnd_setversion'),
    }
  })
}

/** One answer: a score 0–5, or N/A where the criterion allows it. */
export type Answer = { score: number } | { na: true }
export type Answers = Record<string, Answer | undefined>

export interface Evaluation {
  id: string
  offerId: string
  endUserId?: string
  endUserName: string
  gateScore?: number
  overallScore?: number
  decision?: number
  note: string
  answers: Answers
  scoreRowIds: Record<string, string>
}

export async function listEvaluations(): Promise<Evaluation[]> {
  const [evs, scores] = await Promise.all([
    getAllRows(Tnd_offerevaluationsService, { filter: 'statecode eq 0' }).then((r) => unwrap(r, 'Load evaluations')),
    getAllRows(Tnd_offerevaluationscoresService, { filter: 'statecode eq 0' }).then((r) => unwrap(r, 'Load scores')),
  ])
  return toEvaluations(evs, scores)
}

/** The offer's evaluation as saved now: another engineer, or a save that stopped half way, may have created it. */
async function currentEvaluation(offerId: string): Promise<Evaluation | undefined> {
  const evs = unwrap(await getAllRows(Tnd_offerevaluationsService, { filter: `_tnd_offer_value eq ${offerId} and statecode eq 0`, orderBy: ['createdon asc'], top: 1 }), 'Check evaluation')
  if (!evs.length) return undefined
  const scores = unwrap(await getAllRows(Tnd_offerevaluationscoresService, {
    filter: `_tnd_evaluation_value eq ${evs[0].tnd_offerevaluationid} and statecode eq 0`,
  }), 'Check scores')
  return toEvaluations(evs, scores)[0]
}

function toEvaluations(evs: unknown[], scores: unknown[]): Evaluation[] {
  const byEval = new Map<string, Row[]>()
  for (const s of scores) {
    const r = s as unknown as Row
    const e = lookup(r, 'tnd_evaluation')
    if (e) byEval.set(e, [...(byEval.get(e) ?? []), r])
  }
  return evs.map((x) => {
    const r = x as unknown as Row
    const id = str(r, 'tnd_offerevaluationid')
    const answers: Answers = {}
    const scoreRowIds: Record<string, string> = {}
    for (const s of byEval.get(id) ?? []) {
      const c = lookup(s, 'tnd_criterion')
      if (!c) continue
      scoreRowIds[c] = str(s, 'tnd_offerevaluationscoreid')
      answers[c] = s.tnd_isna === true ? { na: true } : s.tnd_score != null ? { score: Number(s.tnd_score) } : undefined
    }
    return {
      id, offerId: lookup(r, 'tnd_offer') ?? '', endUserId: lookup(r, 'tnd_enduserselected'), endUserName: str(r, 'tnd_enduserselectedname'),
      gateScore: num(r, 'tnd_gatescore'), overallScore: num(r, 'tnd_overallscore'), decision: toChoice(r.tnd_decision), note: str(r, 'tnd_note'),
      answers, scoreRowIds,
    }
  })
}

/* ---------- scoring rules ---------- */

export const GATE_PASS = 3

export interface ScoreState {
  gateScored: boolean
  gateScore?: number
  gatePassed?: boolean
  otherScored: number
  otherTotal: number
  complete: boolean
  overall?: number
}

/** FR-12a: (Spec × 30 + End User × 15) ÷ 45. FR-12b: Σ (score ÷ 5 × weight) ÷ applicable weight × 100. */
export function scoreState(criteria: Criterion[], answers: Answers): ScoreState {
  const gates = criteria.filter((c) => c.gate)
  const others = criteria.filter((c) => !c.gate)
  const val = (c: Criterion) => { const a = answers[c.id]; return a && 'score' in a ? a.score : undefined }
  const gateScored = gates.length > 0 && gates.every((c) => val(c) != null)
  const gateWeight = gates.reduce((s, c) => s + c.weight, 0)
  const gateScore = gateScored && gateWeight ? Math.round((gates.reduce((s, c) => s + val(c)! * c.weight, 0) / gateWeight) * 100) / 100 : undefined
  const gatePassed = gateScore == null ? undefined : gateScore >= GATE_PASS
  const otherScored = others.filter((c) => answers[c.id] != null).length
  const complete = !!gatePassed && otherScored === others.length
  let overall: number | undefined
  if (gatePassed) {
    let points = 0
    let applicable = 0
    for (const c of criteria) {
      const a = answers[c.id]
      if (a && 'na' in a) continue
      applicable += c.weight
      if (a) points += (a.score / 5) * c.weight
    }
    overall = applicable ? Math.round((points / applicable) * 1000) / 10 : 0
  }
  return { gateScored, gateScore, gatePassed, otherScored, otherTotal: others.length, complete, overall }
}

export interface SaveInput {
  offer: Offer
  criteria: Criterion[]
  answers: Answers
  endUserId?: string
  endUserName?: string
  finalDecision?: number
  note: string
  prices: PriceRecord[]
}

/**
 * Saves the evaluation and its per-criterion scores, then reflects the decision on the offer.
 * Returns the message the stories specify. Gate failure keeps only the two mandatory scores.
 */
export async function saveEvaluation(i: SaveInput): Promise<{ message: string; evaluation: Evaluation; offerStatus: number; price?: PriceRecord }> {
  const st = scoreState(i.criteria, i.answers)
  if (!st.gateScored) throw new Error('Score the two mandatory criteria first') // #84763 AC-01

  let decision: number
  if (!st.gatePassed) decision = DECISION.Rejected // #84763 AC-02
  // Waiting on the supplier: allowed at any point after the gate passes; scores so far are kept.
  else if (i.finalDecision === DECISION.Clarification) decision = DECISION.Clarification
  else if (!st.complete) decision = DECISION.Stage1Passed // #84763 AC-03
  else {
    if (!i.endUserId) throw new Error('Select the end user whose feedback was used') // #81277 AC-01
    if (i.finalDecision !== DECISION.Approved && i.finalDecision !== DECISION.Rejected) throw new Error('Choose the decision: Approved or Rejected')
    decision = i.finalDecision
  }
  const existing = await currentEvaluation(i.offer.id)
  if (existing?.decision === DECISION.Approved && decision !== DECISION.Approved) {
    throw new Error('This offer is already Approved and in Price Master; its decision cannot be replaced by this save')
  }

  // Keep only gate answers when rejected at the gate.
  const keep = st.gatePassed ? i.answers : Object.fromEntries(i.criteria.filter((c) => c.gate).map((c) => [c.id, i.answers[c.id]]))
  const version = i.criteria[0]?.version || 'v1'
  const evalRec: Row = {
    tnd_name: `${i.offer.reference} evaluation`.slice(0, 200), tnd_gatescore: st.gateScore, tnd_overallscore: st.gatePassed ? st.overall : null,
    tnd_decision: decision, tnd_note: i.note.trim(), tnd_setversion: version,
    'tnd_EndUserSelected@odata.bind': i.endUserId ? bind('systemusers', i.endUserId) : null,
  }
  // Null clears a user saved earlier; with none saved there is nothing to clear.
  if (!i.endUserId && !existing?.endUserId) delete evalRec['tnd_EndUserSelected@odata.bind']
  let evalId = existing?.id
  if (evalId) unwrap(await Tnd_offerevaluationsService.update(evalId, asRec(evalRec)), 'Save evaluation')
  else {
    evalRec['tnd_Offer@odata.bind'] = bind('tnd_offers', i.offer.id)
    evalId = unwrap(await Tnd_offerevaluationsService.create(asRec(evalRec)), 'Save evaluation').tnd_offerevaluationid
  }

  // Upsert one score row per answered criterion; remove rows no longer answered.
  const rowIds: Record<string, string> = { ...(existing?.scoreRowIds ?? {}) }
  for (const c of i.criteria) {
    const a = keep[c.id]
    const rowId = rowIds[c.id]
    if (!a) {
      if (rowId) { await Tnd_offerevaluationscoresService.delete(rowId); delete rowIds[c.id] }
      continue
    }
    const rec: Row = { tnd_isna: 'na' in a, tnd_score: 'score' in a ? a.score : null }
    if (rowId) unwrap(await Tnd_offerevaluationscoresService.update(rowId, asRec(rec)), `Save score: ${c.name}`)
    else {
      rec.tnd_name = c.name.slice(0, 200)
      rec['tnd_Evaluation@odata.bind'] = bind('tnd_offerevaluations', evalId)
      rec['tnd_Criterion@odata.bind'] = bind('tnd_evaluationcriterions', c.id)
      rowIds[c.id] = unwrap(await Tnd_offerevaluationscoresService.create(asRec(rec)), `Save score: ${c.name}`).tnd_offerevaluationscoreid
    }
  }

  const offerStatus = decision === DECISION.Approved ? OFFER_STATUS.Approved : decision === DECISION.Rejected ? OFFER_STATUS.Rejected
    : decision === DECISION.Clarification ? OFFER_STATUS.Clarification : OFFER_STATUS.Pending
  if (offerStatus !== i.offer.status) unwrap(await Tnd_offersService.update(i.offer.id, asRec({ tnd_status: offerStatus })), 'Update offer status')

  // #81277 AC-02: an Approved offer becomes an Approved Price Master record (once).
  let price: PriceRecord | undefined
  let priceNote = ''
  if (decision === DECISION.Approved) {
    const already = i.prices.some((p) => p.relatedOfferId === i.offer.id)
      || unwrap(await getAllRows(Tnd_pricemastersService, { select: ['tnd_pricemasterid'], filter: `_tnd_relatedoffer_value eq ${i.offer.id}`, top: 1 }), 'Check Price Master').length > 0
    if (already) priceNote = 'already in Price Master'
    else if (!i.offer.refId && !i.offer.lineId) priceNote = 'not added to Price Master — the offer is not linked to reference equipment or a project line'
    else {
      // A reference-equipment offer prices the reference; an offer on a manual line prices that line.
      price = await createPrice({
        refId: i.offer.refId || undefined, lineId: i.offer.refId ? undefined : i.offer.lineId, refCode: i.offer.reference, sourceType: i.offer.submittedByRole === ROLE.Commercial ? SOURCE.CommercialOffer : SOURCE.SupplyChainOffer,
        relatedOfferId: i.offer.id, currency: i.offer.currency ?? 932100000, unitPrice: i.offer.unitPrice ?? 0, priceDate: i.offer.offerDate || today(),
        sourceReference: i.offer.reference, supplier: i.offer.supplier, brand: i.offer.brand, model: i.offer.model,
        shipping: 0, customs: 0, installation: 0, vat: 0, status: PRICE_STATUS.Approved,
      })
      priceNote = 'offer added to Price Master'
    }
  }

  const fmt2 = (n?: number) => (n ?? 0).toFixed(2)
  const message = !st.gatePassed
    ? `Saved · rejected at the mandatory gate (${fmt2(st.gateScore)} / 5)`
    : decision === DECISION.Clarification
      ? `Saved · pending supplier clarification (${st.otherScored} of ${st.otherTotal} criteria scored) · no effect on Budget or ranking`
    : !st.complete
      ? `Saved · gate passed (${fmt2(st.gateScore)} / 5) · Stage 2 ${st.otherScored ? 'in progress' : 'pending'} (${st.otherScored} of ${st.otherTotal} scored)`
      : `Saved · ${st.overall?.toFixed(1)}/100 · ${decision === DECISION.Approved ? priceNote : 'rejected'}`

  return {
    message, offerStatus, price,
    evaluation: {
      id: evalId!, offerId: i.offer.id, endUserId: i.endUserId, endUserName: i.endUserName ?? '', gateScore: st.gateScore,
      overallScore: st.gatePassed ? st.overall : undefined, decision, note: i.note.trim(), answers: keep as Answers, scoreRowIds: rowIds,
    },
  }
}

/* ---------- ranking (#81277 AC-03) ---------- */

export const itemKey = (o: Offer) => (o.offerFor === OFFER_FOR.Capex ? `capex:${o.capexLine.trim().toUpperCase()}` : `line:${o.lineId ?? ''}`)

export interface Ranked { offer: Offer; evaluation?: Evaluation; rank?: number; eligible: boolean; recommendation: string }

/**
 * Ranks offers only against offers for the same item (a room equipment line or a CAPEX line).
 * Eligible = evaluation completed and Approved. Order: eligible first → higher score → lower price
 * (offers in different currencies are compared through the exchange rates; without a rate they come last);
 * only eligible offers get a rank number.
 */
export function rankGroup(offers: Offer[], evals: Map<string, Evaluation>, rates: FxRate[]): Ranked[] {
  const base = offers[0]?.currency
  const price = (o: Offer) => {
    const rate = o.currency === base ? 1 : o.currency != null && base != null ? rateFor(rates, o.currency, base) : undefined
    return o.unitPrice != null && rate ? o.unitPrice * rate : Number.MAX_VALUE
  }
  const rows = offers.map((o) => {
    const e = evals.get(o.id)
    return { offer: o, evaluation: e, eligible: e?.decision === DECISION.Approved && e.overallScore != null }
  })
  rows.sort((a, b) =>
    Number(b.eligible) - Number(a.eligible)
    || (b.evaluation?.overallScore ?? -1) - (a.evaluation?.overallScore ?? -1)
    || price(a.offer) - price(b.offer))
  let n = 0
  return rows.map((r) => {
    const rank = r.eligible ? ++n : undefined
    const d = r.evaluation?.decision
    const rec = !r.evaluation ? 'Not evaluated' : d === DECISION.Rejected ? 'Not eligible' : d === DECISION.Clarification ? 'Awaiting supplier clarification'
      : !r.eligible ? 'Evaluation in progress'
      : rank === 1 ? 'Highest ranked eligible offer' : 'Eligible'
    return { offer: r.offer, evaluation: r.evaluation, rank, eligible: r.eligible, recommendation: rec }
  })
}
