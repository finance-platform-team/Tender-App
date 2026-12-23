// Price Master: FR-08 (#84138) Update Reference Equipment Price, FR-09 (#84139) Bulk Import Approved Price List.
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  Boxes, Check, Clock, Download, FileUp, History, Hourglass, MessageSquare, Paperclip, PencilLine, Plus, Search, ShieldCheck, Star, Tag, Upload, X,
} from 'lucide-react'
import { listDepartmentMasters } from '../data/repo'
import { useProjects } from '../data/projectStore'
import { listAllReferences } from '../data/reference'
import type { Reference } from '../data/workspace'
import { deptTitle } from '../data/types'
import {
  Currency, localCurrency, ManualPriceSource, OFFER_STATUS, OfferStatus, PRICE_STATUS, PriceSourceType, PriceStatus, SOURCE, label, today,
} from '../data/choices'
import {
  FUTURE_PRICE_MSG, MAX_ATTACHMENT_BYTES, REJECT_COMMENT_MSG, approvedAt, createPrice, priceForLine, reviewPrice, isOfferSource, landedCost, latestApproved, listOffers, listPrices, money, statusFor,
  type OfferRef, type PriceRecord,
} from '../data/prices'
import { loadAccess } from '../data/offers'
import { TEMPLATE_CSV, importValidRows, parseCsv, validateRows, type ImportRow } from '../data/priceImport'
import { Drawer, EmptyState, StatusPill, type Tone } from '../components/ui'
import { ChoiceSelect, Field } from '../components/form'
import { useToast } from '../components/hooks'

const errText = (e: unknown) => (e as Error).message
const DAY = 24 * 60 * 60 * 1000
/** "Current" = an approved price dated within the past 3 months. */
const FRESH_DAYS = 90
type Freshness = 'current' | 'old' | 'none'
type StatusFilter = 'all' | Freshness | 'pending' | 'priced'
type Scope = 'all' | 'project'

/**
 * What a price can belong to: a governed reference equipment (shared by all projects) or one of the
 * selected project's manual lines (no reference, so it is priced on its own).
 */
interface Subject {
  key: string // 'ref:<id>' | 'line:<id>'
  kind: 'ref' | 'line'
  id: string
  name: string
  code: string
  dept: string
  brand: string
  model: string
}

const subjectKey = (p: PriceRecord) => (p.lineId ? `line:${p.lineId}` : `ref:${p.refId}`)

/** One row per subject, built from all its price records. */
interface EquipmentRow {
  s: Subject
  dept: string
  records: PriceRecord[]
  latest?: PriceRecord
  pending: PriceRecord[]
  recent: number
  freshness: Freshness
}

const freshnessOf = (p: PriceRecord | undefined, now: number): Freshness =>
  !p ? 'none' : now - Date.parse(p.priceDate) <= FRESH_DAYS * DAY ? 'current' : 'old'

function buildEquipmentRows(subjects: Subject[], prices: PriceRecord[], now = Date.now()): EquipmentRow[] {
  const byKey = new Map<string, PriceRecord[]>()
  for (const p of prices) byKey.set(subjectKey(p), [...(byKey.get(subjectKey(p)) ?? []), p])
  return subjects.map((s) => {
    const records = (byKey.get(s.key) ?? []).slice().sort((a, b) => b.priceDate.localeCompare(a.priceDate) || approvedAt(b).localeCompare(approvedAt(a)))
    const latest = s.kind === 'ref' ? latestApproved(records, s.id) : priceForLine(records, { id: s.id })
    const approved = records.filter((p) => p.status === PRICE_STATUS.Approved)
    return {
      s, dept: s.dept, records, latest,
      pending: records.filter((p) => p.status === PRICE_STATUS.Pending),
      recent: approved.filter((p) => now - Date.parse(p.priceDate) <= FRESH_DAYS * DAY).length,
      freshness: freshnessOf(latest, now),
    }
  }).sort((a, b) => Number(a.s.kind === 'line') - Number(b.s.kind === 'line') || a.dept.localeCompare(b.dept) || a.s.name.localeCompare(b.s.name))
}

const matches = (r: EquipmentRow, f: StatusFilter) =>
  f === 'all' ? true : f === 'pending' ? r.pending.length > 0 : f === 'priced' ? !!r.latest : r.freshness === f

const FRESH_PILL: Record<Freshness, { tone: Tone; text: string }> = {
  current: { tone: 'ok', text: 'Current' },
  old: { tone: 'warn', text: 'Older than 3 months' },
  none: { tone: 'bad', text: 'No approved price' },
}

export function PriceMaster() {
  const { project, tree } = useProjects()
  const [refs, setRefs] = useState<Reference[]>()
  const [depts, setDepts] = useState<Map<string, string>>(new Map())
  const [prices, setPrices] = useState<PriceRecord[]>()
  const [offers, setOffers] = useState<OfferRef[]>([])
  const [loadErr, setLoadErr] = useState<string>()
  const [q, setQ] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [scope, setScope] = useState<Scope>('all')
  const [panel, setPanel] = useState<'add' | 'import'>()
  const [panelKey, setPanelKey] = useState(0)
  const [fixedRef, setFixedRef] = useState<string>()
  const [historyRef, setHistoryRef] = useState<string>()
  const [approving, setApproving] = useState<string>()
  // Only Biomedical approves or rejects a price (SRS 4: role enforced at the action).
  const [canReview, setCanReview] = useState(false)
  const { toast, node: toastNode } = useToast()

  useEffect(() => {
    let alive = true
    loadAccess().then((a) => { if (alive) setCanReview(a.canEvaluate) }).catch(() => { /* stays read only */ })
    return () => { alive = false }
  }, [])

  useEffect(() => {
    let alive = true
    Promise.all([listAllReferences(), listDepartmentMasters(), listPrices(), listOffers()])
      .then(([r, d, p, o]) => { if (alive) { setRefs(r); setDepts(new Map(d.map((x) => [x.id, x.name]))); setPrices(p); setOffers(o) } })
      .catch((e) => { if (alive) setLoadErr(errText(e)) })
    return () => { alive = false }
  }, [])

  const deptName = useCallback((id: string) => depts.get(id) ?? '', [depts])
  // Reference equipment, then the selected project's active manual lines.
  const subjects = useMemo<Subject[] | undefined>(() => {
    if (!refs) return undefined
    const roomById = new Map(tree.rooms.map((r) => [r.id, r]))
    const deptById = new Map(tree.departments.map((d) => [d.id, d]))
    const fromRefs: Subject[] = refs.map((r) => ({ key: `ref:${r.id}`, kind: 'ref', id: r.id, name: r.name, code: r.refCode, dept: deptName(r.departmentId), brand: r.brand, model: r.model }))
    const fromLines: Subject[] = tree.lines.filter((l) => !l.refId && !l.isRemoved).map((l) => {
      const room = roomById.get(l.roomId)
      const d = room ? deptById.get(room.projectDepartmentId) : undefined
      return { key: `line:${l.id}`, kind: 'line', id: l.id, name: l.name, code: 'Manual', dept: [d ? deptTitle(d) : '', room?.roomMark].filter(Boolean).join(' · '), brand: l.brand, model: l.model }
    })
    return [...fromRefs, ...fromLines]
  }, [refs, tree, deptName])
  const allRows = useMemo(() => (subjects && prices ? buildEquipmentRows(subjects, prices) : undefined), [subjects, prices])
  const projectRefIds = useMemo(() => new Set(tree.lines.filter((l) => !l.isRemoved && l.refId).map((l) => l.refId!)), [tree.lines])
  const scoped = (allRows ?? []).filter((r) => scope === 'all' || r.s.kind === 'line' || projectRefIds.has(r.s.id))

  const needle = q.trim().toLowerCase()
  const rows = scoped
    .filter((r) => matches(r, statusFilter))
    .filter((r) => !needle || [r.s.name, r.s.code, r.dept, r.s.brand, r.s.model, ...r.records.flatMap((p) => [p.supplier, p.sourceReference, p.brand, p.model])]
      .some((s) => s.toLowerCase().includes(needle)))

  const priced = scoped.filter((r) => r.latest).length
  const coverage = scoped.length ? Math.round((priced / scoped.length) * 100) : 0
  const current = scoped.filter((r) => r.freshness === 'current').length
  const pendingCount = scoped.reduce((s, r) => s + r.pending.length, 0)
  const count = (f: StatusFilter) => scoped.filter((r) => matches(r, f)).length
  // Cards act as filters; clicking the active card clears it.
  const pick = (f: StatusFilter) => setStatusFilter((cur) => (cur === f ? 'all' : f))

  const open = (p: 'add' | 'import', refId?: string) => { setFixedRef(refId); setPanel(p); setPanelKey((k) => k + 1) }
  const history = allRows?.find((r) => r.s.key === historyRef)

  /** Throws on failure so the History drawer can keep the comment and show the error. */
  const onReview = async (p: PriceRecord, decision: 'approve' | 'reject', comment: string) => {
    setApproving(p.id)
    try {
      const res = await reviewPrice(p.id, decision, comment)
      setPrices((list) => (list ?? []).map((x) => (x.id === p.id ? { ...x, ...res } : x)))
      toast(decision === 'approve' ? 'Price approved' : 'Price rejected')
    } finally { setApproving(undefined) }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Price Master</h1>
          <p className="page-sub">One row per reference equipment, plus the selected project's manual lines. Budget uses each one's latest approved Landed Unit Cost; every price stays in its history.</p>
        </div>
        <div className="page-actions">
          <button className="btn" onClick={() => open('import')} disabled={!refs}><FileUp /> Bulk Import</button>
          <button className="btn btn-primary" onClick={() => open('add')} disabled={!refs}><Plus /> Add Price Record</button>
        </div>
      </div>

      {loadErr && <div className="form-error" role="alert">{loadErr}</div>}

      <div className="kpis">
        <PmKpi icon={<Boxes />} tone="accent" label={scope === 'project' ? 'Project Equipment' : 'Equipment'} value={String(scoped.length)}
          sub={scope === 'project' ? `Items used in ${project?.name ?? 'this project'}` : `Reference equipment${project ? ' + manual lines of ' + project.name : ''}`}
          active={statusFilter === 'all'} onClick={() => setStatusFilter('all')} />
        <PmKpi icon={<ShieldCheck />} tone={coverage >= 80 ? 'ok' : coverage >= 40 ? 'warn' : 'bad'} label="Approved Price Coverage" value={`${coverage}%`}
          sub={`${priced} of ${scoped.length} have an approved price`} active={statusFilter === 'priced'} onClick={() => pick('priced')} />
        <PmKpi icon={<Clock />} tone="info" label="Current Prices" value={String(current)} sub="Latest approved price dated within 3 months"
          active={statusFilter === 'current'} onClick={() => pick('current')} />
        <PmKpi icon={<Hourglass />} tone={pendingCount ? 'warn' : 'ok'} label="Pending Price Evidence" value={String(pendingCount)} sub="Records awaiting approval"
          active={statusFilter === 'pending'} onClick={() => pick('pending')} />
      </div>

      <section className="table-card">
        <div className="card-head pm-filters">
          <label className="table-search">
            <Search />
            <input className="input" placeholder="Search equipment, brand, supplier, reference…" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <select className="input pm-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)} aria-label="Price status">
            <option value="all">All statuses ({count('all')})</option>
            <option value="priced">Has approved price ({count('priced')})</option>
            <option value="current">Current ({count('current')})</option>
            <option value="old">Older than 3 months ({count('old')})</option>
            <option value="none">No approved price ({count('none')})</option>
            <option value="pending">Has pending evidence ({count('pending')})</option>
          </select>
          {project && (
            <select className="input pm-select" value={scope} onChange={(e) => setScope(e.target.value as Scope)} aria-label="Equipment scope">
              <option value="all">All reference equipment</option>
              <option value="project">Used in {project.name}</option>
            </select>
          )}
        </div>
        {!allRows && !loadErr && <div className="dropdown-empty">Loading…</div>}
        {allRows && rows.length === 0 && (
          <EmptyState icon={<Tag />} title={allRows.length ? 'No matching equipment' : 'No reference equipment yet'}>
            {!allRows.length && 'Add equipment to Department Equipment Reference first, then record its prices here.'}
          </EmptyState>
        )}
        {rows.length > 0 && (
          <div className="table-scroll">
            <table className="data static pm-table">
              <thead>
                <tr>
                  <th>Equipment</th><th>Brand / Model</th><th>Prices (3 months)</th><th className="r">Latest Approved Price</th><th>Price Date</th>
                  <th>Freshness</th><th>Source</th><th>Supplier</th><th>Approval</th><th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const p = r.latest
                  const fresh = FRESH_PILL[r.freshness]
                  const brand = p?.brand || r.s.brand
                  const model = p?.model || r.s.model
                  return (
                    <tr key={r.s.key}>
                      <td>
                        <div className="cell-name">{r.s.name}</div>
                        <div className="cell-sub">{r.s.kind === 'line' ? <StatusPill tone="info">Manual</StatusPill> : <span className="mono">{r.s.code}</span>} · {r.dept || '—'}</div>
                      </td>
                      <td>
                        <div>{brand || '—'}</div>
                        <div className="cell-sub">{model || '—'}</div>
                      </td>
                      <td>
                        {r.recent
                          ? <StatusPill tone="ok">{r.recent} price{r.recent === 1 ? '' : 's'}</StatusPill>
                          : <StatusPill tone="warn">None in 3 months</StatusPill>}
                      </td>
                      <td className="r nowrap">
                        {p ? <>
                          <b>{money(p.landed, p.currency)}</b>
                          {p.landed !== p.unitPrice && <div className="cell-sub">Unit {money(p.unitPrice, p.currency)}</div>}
                        </> : '—'}
                      </td>
                      <td className="nowrap">{p?.priceDate || '—'}</td>
                      <td><StatusPill tone={fresh.tone}>{fresh.text}</StatusPill></td>
                      <td>
                        <div>{p ? label(PriceSourceType, p.sourceType) : '—'}</div>
                        {p && <div className="cell-sub">{p.sourceReference || '—'}{p.attachmentName && <> · <Paperclip size={11} /></>}</div>}
                      </td>
                      <td>{p?.supplier || '—'}</td>
                      <td>
                        {p ? <StatusPill tone="ok">Approved</StatusPill> : r.pending.length ? <StatusPill tone="warn">Pending approval</StatusPill> : <StatusPill tone="none">Missing</StatusPill>}
                        {p && r.pending.length > 0 && <div className="cell-sub">+{r.pending.length} pending</div>}
                      </td>
                      <td className="r">
                        <div className="pm-actions">
                          <button className="btn" onClick={() => open('add', r.s.key)}><PencilLine /> Update Price</button>
                          <button className="btn btn-ghost" onClick={() => setHistoryRef(r.s.key)} disabled={!r.records.length}
                            title={r.records.length ? 'Price history' : 'No price records yet'}>
                            <History /> {r.records.length}
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <PriceDrawer
        key={`p${panelKey}`} open={panel === 'add'} region={project?.country} subjects={subjects ?? []} offers={offers} fixedKey={fixedRef}
        onClose={() => setPanel(undefined)}
        onSaved={(p) => { setPrices((l) => [p, ...(l ?? [])]); setPanel(undefined); toast(p.status === PRICE_STATUS.Approved ? 'Price updated' : 'Price saved as pending evidence') }}
      />
      <ImportDrawer
        key={`i${panelKey}`} open={panel === 'import'} refs={refs ?? []} deptName={deptName} existing={prices ?? []}
        onClose={() => setPanel(undefined)}
        onImported={(list) => setPrices((l) => [...list, ...(l ?? [])])}
      />
      <HistoryDrawer key={historyRef ?? 'none'} row={history} canReview={canReview} approving={approving} onReview={onReview} onClose={() => setHistoryRef(undefined)}
        onUpdate={() => { const id = historyRef; setHistoryRef(undefined); open('add', id) }} />
      {toastNode}
    </div>
  )
}

/** A KPI card that filters the table when clicked. */
function PmKpi({ icon, tone, label: title, value, sub, active, onClick }: {
  icon: ReactNode; tone: 'accent' | 'info' | 'ok' | 'warn' | 'bad'; label: string; value: string; sub: string; active: boolean; onClick: () => void
}) {
  return (
    <button type="button" className={`kpi kpi-filter${tone === 'accent' ? '' : ` ${tone}`}${active ? ' active' : ''}`} onClick={onClick} aria-pressed={active}
      title={active ? 'Showing these equipment' : 'Show these equipment'}>
      <div className="kpi-top"><span className={`kpi-icon tint-${tone}`}>{icon}</span><span className="kpi-label">{title}</span></div>
      <div className="kpi-value nowrap">{value}</div>
      <div className="kpi-ctx">{sub}</div>
    </button>
  )
}

/* ---------- price history for one equipment ---------- */

const STATUS_TONE: Record<number, Tone> = { [PRICE_STATUS.Approved]: 'ok', [PRICE_STATUS.Pending]: 'warn', [PRICE_STATUS.Rejected]: 'bad' }

function HistoryDrawer({ row, canReview, approving, onReview, onClose, onUpdate }: {
  row?: EquipmentRow; canReview: boolean; approving?: string
  onReview: (p: PriceRecord, decision: 'approve' | 'reject', comment: string) => Promise<void>
  onClose: () => void; onUpdate: () => void
}) {
  const fmtAt = (iso?: string) => (iso ? new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—')
  const [comments, setComments] = useState<Record<string, string>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const review = async (p: PriceRecord, decision: 'approve' | 'reject') => {
    const comment = comments[p.id] ?? ''
    if (decision === 'reject' && !comment.trim()) { setErrors((e) => ({ ...e, [p.id]: REJECT_COMMENT_MSG })); return }
    setErrors((e) => ({ ...e, [p.id]: '' }))
    try { await onReview(p, decision, comment) } catch (ex) { setErrors((e) => ({ ...e, [p.id]: errText(ex) })) }
  }
  return (
    <Drawer open={!!row} title={row ? `Price History · ${row.s.name}` : 'Price History'} icon={<History />} onClose={onClose} footer={<>
      <button className="btn" type="button" onClick={onClose}>Close</button>
      <button className="btn btn-primary" type="button" onClick={onUpdate}><PencilLine /> Update Price</button>
    </>}>
      {row && (
        <div className="form-grid">
          <div className="cell-sub"><span className="mono">{row.s.code}</span> · {row.dept || '—'} · {row.records.length} record{row.records.length === 1 ? '' : 's'}</div>
          <ol className="pm-history">
            {row.records.map((p) => {
              const used = p.id === row.latest?.id
              const approved = p.status === PRICE_STATUS.Approved
              const rejected = p.status === PRICE_STATUS.Rejected
              const pending = p.status === PRICE_STATUS.Pending
              const busy = approving === p.id
              return (
                <li key={p.id} className={used ? 'used' : rejected ? 'rejected' : ''}>
                  <div className="pm-history-head">
                    <b>{money(p.landed, p.currency)}</b>
                    <span className="cell-sub">{p.priceDate}</span>
                    <StatusPill tone={STATUS_TONE[p.status ?? -1] ?? 'none'}>{label(PriceStatus, p.status)}</StatusPill>
                    {used && <span className="cell-sub in-use"><Star size={11} /> Used by Budget</span>}
                  </div>
                  <div className="cell-sub">
                    {[label(PriceSourceType, p.sourceType), p.sourceReference, p.supplier, [p.brand, p.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ') || '—'}
                    {p.attachmentName && <> · <Paperclip size={11} /> {p.attachmentName}</>}
                  </div>
                  {p.paidAmount && p.exchangeRate ? (
                    <div className="cell-sub">Amount {money(p.paidAmount, p.paidCurrency)} ÷ {p.exchangeRate} {label(Currency, p.paidCurrency)} per {label(Currency, p.currency)} = {money(p.unitPrice, p.currency)}</div>
                  ) : null}
                  {(p.shipping || p.customs || p.installation || p.vat) ? (
                    <div className="cell-sub">
                      Unit {money(p.unitPrice, p.currency)} + shipping {money(p.shipping)} + customs {money(p.customs)} + installation {money(p.installation)} + VAT {money(p.vat)}
                    </div>
                  ) : null}
                  <div className="cell-sub">
                    {approved ? `Approved ${fmtAt(approvedAt(p))}` : rejected ? `Rejected ${fmtAt(p.modifiedOn)}` : `Recorded ${fmtAt(p.createdOn)}`}
                    {(approved || rejected) && p.modifiedBy && ` · by ${p.modifiedBy}`}
                  </div>
                  {p.reviewComment && <div className="pm-comment"><MessageSquare size={12} /> {p.reviewComment}</div>}
                  {pending && !canReview && <div className="cell-sub">Waiting for a Biomedical Engineer to approve or reject it.</div>}
                  {pending && canReview && (
                    <div className="pm-review">
                      <textarea className="input" rows={2} maxLength={2000} placeholder="Comment (required to reject)" value={comments[p.id] ?? ''} disabled={busy}
                        onChange={(e) => { const v = e.target.value; setComments((c) => ({ ...c, [p.id]: v })); setErrors((x) => ({ ...x, [p.id]: '' })) }}
                        aria-label={`Review comment for the ${p.priceDate} price`} />
                      <div className="pm-review-actions">
                        <button className="btn btn-primary" onClick={() => void review(p, 'approve')} disabled={busy}><Check /> {busy ? 'Saving…' : 'Approve'}</button>
                        <button className="btn btn-danger-ghost" onClick={() => void review(p, 'reject')} disabled={busy}><X /> Reject</button>
                      </div>
                      {errors[p.id] && <div className="form-error" role="alert">{errors[p.id]}</div>}
                    </div>
                  )}
                </li>
              )
            })}
          </ol>
        </div>
      )}
    </Drawer>
  )
}

/* ---------- FR-08: add price record ---------- */

const toUnitPrice = (amount: string, rate: string) => String(Math.round((Number(amount) / Number(rate)) * 100) / 100)

const RATE_EXAMPLE: Record<number, string> = { 932100000: 'e.g. 50', 932100002: 'e.g. 3.75', 932100003: 'e.g. 3.67' }

function PriceDrawer({ open, region, subjects, offers, fixedKey, onClose, onSaved }: {
  /** Region of the selected project: decides the currency the amount is written in. */
  region?: string
  open: boolean; subjects: Subject[]; offers: OfferRef[]
  /** Update Price: the equipment (reference or manual line) is already chosen and cannot be changed. */
  fixedKey?: string
  onClose: () => void; onSaved: (p: PriceRecord) => void
}) {
  const preset = fixedKey ? subjects.find((s) => s.key === fixedKey) : undefined
  const [f, setF] = useState({
    ref: preset?.key ?? '', source: String(SOURCE.PurchaseOrder), offer: '', currency: String(932100001), price: '', date: today(),
    sourceRef: '', supplier: '', brand: preset?.brand ?? '', model: preset?.model ?? '', shipping: '', customs: '', installation: '', vat: '', amount: '', rate: '',
  })
  const [file, setFile] = useState<File>()
  const [err, setErr] = useState<string>()
  const [busy, setBusy] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const set = (k: keyof typeof f, v: string) => { setF((x) => ({ ...x, [k]: v })); setErr(undefined) }
  // Unit Price (in the chosen currency) = amount in the region's currency ÷ today's rate.
  const convert = (k: 'amount' | 'rate', v: string) => {
    setF((x) => {
      const nx = { ...x, [k]: v }
      if (Number(nx.amount) > 0 && Number(nx.rate) > 0) nx.price = toUnitPrice(nx.amount, nx.rate)
      return nx
    })
    setErr(undefined)
  }
  const code = Currency[Number(f.currency)]
  const local = localCurrency(region)
  const localCode = Currency[local]
  const foreign = Number(f.currency) !== local
  const converted = Number(f.amount) > 0 && Number(f.rate) > 0 && f.price === toUnitPrice(f.amount, f.rate)
  // A rate typed for one currency must not stay on another one, nor the price calculated from it.
  const pickCurrency = (v: string) => { setF((x) => ({ ...x, currency: v, rate: '', amount: '', price: converted ? '' : x.price })); setErr(undefined) }
  const close = () => { if (!busy) onClose() }

  const sorted = useMemo(() => [...subjects].sort((a, b) => a.dept.localeCompare(b.dept) || a.name.localeCompare(b.name)), [subjects])
  const refOptions = sorted.filter((s) => s.kind === 'ref')
  const lineOptions = sorted.filter((s) => s.kind === 'line')
  const chosen = subjects.find((s) => s.key === f.ref)
  const sourceType = Number(f.source)
  const offerSource = isOfferSource(sourceType)
  const refOffers = offers.filter((o) => !o.refId || (chosen?.kind === 'ref' && o.refId === chosen.id))
  const offer = offers.find((o) => o.id === f.offer)
  const n = (v: string) => (v.trim() === '' ? 0 : Number(v))
  const landed = landedCost({ unitPrice: n(f.price), shipping: n(f.shipping), customs: n(f.customs), installation: n(f.installation), vat: n(f.vat) })
  const willBe = statusFor(sourceType, offerSource ? offer : undefined)

  const pickRef = (key: string) => {
    const s = subjects.find((x) => x.key === key)
    setF((x) => ({ ...x, ref: key, offer: '', brand: x.brand || s?.brand || '', model: x.model || s?.model || '' }))
    setErr(undefined)
  }
  const pickFile = (fl?: File) => {
    setErr(undefined)
    if (fl && fl.size > MAX_ATTACHMENT_BYTES) { setErr('Attachment exceeds the 10 MB limit'); setFile(undefined); if (fileInput.current) fileInput.current.value = ''; return } // AC-06
    setFile(fl)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const ref = chosen
    if (!ref) { setErr('Select the equipment: a reference equipment or a manual line'); return }
    if (offerSource && !offer) { setErr('Select the related offer for this source type'); return } // AC-03
    const price = Number(f.price)
    if (f.price.trim() === '' || !(price > 0)) { setErr('Enter a Unit Price greater than 0'); return }
    if (!f.date) { setErr('Enter the Price Date'); return }
    if (f.date > today()) { setErr(FUTURE_PRICE_MSG); return }
    if ([f.shipping, f.customs, f.installation, f.vat].some((v) => !(n(v) >= 0))) { setErr('Cost components must be 0 or more'); return }
    if (file && file.size > MAX_ATTACHMENT_BYTES) { setErr('Attachment exceeds the 10 MB limit'); return }
    setBusy(true)
    try {
      const saved = await createPrice({
        refId: ref.kind === 'ref' ? ref.id : undefined, lineId: ref.kind === 'line' ? ref.id : undefined,
        refCode: ref.kind === 'ref' ? ref.code : ref.name, sourceType, relatedOfferId: offerSource ? offer?.id : undefined, currency: Number(f.currency),
        unitPrice: price, ...(converted ? { paidAmount: Number(f.amount), paidCurrency: local, exchangeRate: Number(f.rate) } : {}), priceDate: f.date, sourceReference: f.sourceRef, supplier: f.supplier || offer?.supplier || '', brand: f.brand, model: f.model,
        shipping: n(f.shipping), customs: n(f.customs), installation: n(f.installation), vat: n(f.vat), status: willBe,
      }, file)
      onSaved(saved)
    } catch (ex) { setErr(errText(ex)) } finally { setBusy(false) }
  }

  return (
    <Drawer open={open} title={preset ? `Update Price · ${preset.name}` : 'Add Price Record'} icon={<Tag />} onClose={close} footer={<>
      <button className="btn" type="button" onClick={close} disabled={busy}>Cancel</button>
      <button className="btn btn-primary" type="submit" form="price-form" disabled={busy}>{busy ? 'Saving…' : 'Save Price Record'}</button>
    </>}>
      <form id="price-form" className="form-grid" onSubmit={submit} noValidate>
        <Field label="Equipment" required hint={chosen?.kind === 'line' ? 'Manual line: this price is used only for this line in its project.' : 'Reference equipment: this price is shared by every project that uses it.'}>
          <select className="input" value={f.ref} onChange={(e) => pickRef(e.target.value)} disabled={!!preset}>
            <option value="">{subjects.length ? 'Select equipment…' : 'No equipment yet'}</option>
            {refOptions.length > 0 && (
              <optgroup label="Reference equipment (Master)">
                {refOptions.map((s) => <option key={s.key} value={s.key}>{s.name} — {s.dept} ({s.code})</option>)}
              </optgroup>
            )}
            {lineOptions.length > 0 && (
              <optgroup label="Manual lines (selected project)">
                {lineOptions.map((s) => <option key={s.key} value={s.key}>{s.name} — {s.dept} (Manual)</option>)}
              </optgroup>
            )}
          </select>
        </Field>
        <Field label="Source Type" required>
          <ChoiceSelect value={f.source} onChange={(v) => { set('source', v); set('offer', '') }} map={ManualPriceSource} />
        </Field>
        {offerSource && (
          <Field label="Related Offer" required>
            <select className="input" value={f.offer} onChange={(e) => set('offer', e.target.value)}>
              <option value="">{refOffers.length ? 'Select the offer…' : 'No offers recorded yet'}</option>
              {refOffers.map((o) => <option key={o.id} value={o.id}>{o.name}{o.supplier ? ` — ${o.supplier}` : ''} ({label(OfferStatus, o.status) || 'No status'})</option>)}
            </select>
          </Field>
        )}
        <div className="form-row">
          <Field label="Supplier"><input className="input" value={f.supplier} onChange={(e) => set('supplier', e.target.value)} maxLength={200} placeholder={offer?.supplier} /></Field>
          <Field label="Source Reference" hint="PO number, benchmark or offer reference"><input className="input" value={f.sourceRef} onChange={(e) => set('sourceRef', e.target.value)} maxLength={200} /></Field>
        </div>
        <div className={foreign ? 'form-row three' : undefined}>
          <Field label="Currency" required>
            <select className="input" value={f.currency} onChange={(e) => pickCurrency(e.target.value)}>
              {Object.entries(Currency).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
          {foreign && <>
            <Field label={`Today's ${code} Rate`} hint={`${localCode} for 1 ${code}`}>
              <input className="input" type="number" min={0} step="any" value={f.rate} onChange={(e) => convert('rate', e.target.value)} placeholder={RATE_EXAMPLE[local]} />
            </Field>
            <Field label={`Amount (${localCode})`} hint="Price of one unit">
              <input className="input" type="number" min={0} step="any" value={f.amount} onChange={(e) => convert('amount', e.target.value)} />
            </Field>
          </>}
        </div>
        <div className="form-row">
          <Field label={`Unit Price (${code})`} required
            hint={!foreign ? undefined : converted ? `${money(Number(f.amount), local)} ÷ ${f.rate}` : `Calculated from the rate and amount, or type it if you paid in ${code}`}>
            <input className="input" type="number" min={0} step="any" value={f.price} onChange={(e) => set('price', e.target.value)} />
          </Field>
          <Field label="Price Date" required><input className="input" type="date" max={today()} value={f.date} onChange={(e) => set('date', e.target.value)} /></Field>
        </div>
        <div className="form-row">
          <Field label="Brand"><input className="input" value={f.brand} onChange={(e) => set('brand', e.target.value)} maxLength={100} /></Field>
          <Field label="Model"><input className="input" value={f.model} onChange={(e) => set('model', e.target.value)} maxLength={100} /></Field>
        </div>
        <div className="cost-box">
          <div className="field-label">Cost components (per unit, same currency)</div>
          <div className="form-row four">
            {(['shipping', 'customs', 'installation', 'vat'] as const).map((k) => (
              <Field key={k} label={k === 'vat' ? 'VAT' : k[0].toUpperCase() + k.slice(1)}>
                <input className="input" type="number" min={0} step="any" value={f[k]} onChange={(e) => set(k, e.target.value)} placeholder="0" />
              </Field>
            ))}
          </div>
          <div className="cost-total">Landed Unit Cost <b>{money(landed, Number(f.currency))}</b></div>
        </div>
        <Field label="Attachment" hint="PDF, image, Excel, Word or email. Max 10 MB.">
          <input ref={fileInput} className="input" type="file" accept=".pdf,.png,.jpg,.jpeg,.xlsx,.xls,.csv,.doc,.docx,.msg,.eml"
            onChange={(e) => pickFile(e.target.files?.[0])} />
        </Field>
        <div className="field-hint">
          Will be saved as <StatusPill tone={willBe === PRICE_STATUS.Approved ? 'ok' : 'warn'}>{label(PriceStatus, willBe)}</StatusPill>
          {willBe === PRICE_STATUS.Pending && ' — evidence only until approved.'}
          {offerSource && offer && offer.status !== OFFER_STATUS.Approved && ' The related offer is not approved yet.'}
        </div>
        {err && <div className="form-error" role="alert">{err}</div>}
      </form>
    </Drawer>
  )
}

/* ---------- FR-09: bulk import ---------- */

function ImportDrawer({ open, refs, deptName, existing, onClose, onImported }: {
  open: boolean; refs: Reference[]; deptName: (id: string) => string; existing: PriceRecord[]
  onClose: () => void; onImported: (list: PriceRecord[]) => void
}) {
  const [fileName, setFileName] = useState<string>()
  const [rows, setRows] = useState<ImportRow[]>()
  const [err, setErr] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<string>()
  const [result, setResult] = useState<{ imported: number; total: number; skipped: number; failed: { line: number; error: string }[] }>()
  const close = () => { if (!busy) onClose() }

  const load = async (fl?: File) => {
    setErr(undefined); setRows(undefined); setResult(undefined); setFileName(fl?.name)
    if (!fl) return
    if (!/\.csv$/i.test(fl.name)) { setErr('Choose a .csv file'); return }
    const v = validateRows(parseCsv(await fl.text()), refs, deptName, existing)
    if (v.headerError) { setErr(v.headerError); return }
    if (!v.rows.length) { setErr('The file has no data rows'); return }
    setRows(v.rows)
  }

  const valid = rows?.filter((r) => r.input).length ?? 0
  const invalid = (rows?.length ?? 0) - valid

  const run = async () => {
    if (!rows || !valid) return
    setBusy(true)
    try {
      const res = await importValidRows(rows, (d, t) => setProgress(`Importing ${d} of ${t}…`))
      onImported(res.imported)
      setResult({ imported: res.imported.length, total: rows.length, skipped: rows.length - res.imported.length, failed: res.failed })
    } finally { setBusy(false); setProgress(undefined) }
  }

  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob([TEMPLATE_CSV], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url; a.download = 'Price_List_Template.csv'; a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <Drawer open={open} title="Bulk Import Approved Price List" icon={<FileUp />} onClose={close} footer={<>
      <button className="btn" type="button" onClick={close} disabled={busy}>{result ? 'Done' : 'Cancel'}</button>
      {!result && <button className="btn btn-primary" onClick={() => void run()} disabled={busy || !valid}><Upload /> {busy ? progress ?? 'Importing…' : 'Import Valid Rows'}</button>}
    </>}>
      <div className="form-grid">
        <p className="page-sub" style={{ margin: 0 }}>
          CSV columns: Equipment Name, Supplier, Currency (EGP/USD/SAR/AED), Unit Price, Price Date (YYYY-MM-DD), Source Reference, Approval Status.
          Optional: Department, Manufacturer, Model, Shipping %, Customs %, Installation %, VAT %. Only Approved rows are imported.
        </p>
        <div><button className="btn btn-ghost" type="button" onClick={downloadTemplate}><Download /> Download template</button></div>
        <Field label="Price list file" required>
          <input className="input" type="file" accept=".csv,text/csv" disabled={busy || !!result} onChange={(e) => void load(e.target.files?.[0])} />
        </Field>
        {err && <div className="form-error" role="alert">{err}</div>}

        {result && (
          <div className="import-result" role="status">
            <div className="ok"><Check size={14} /> {result.imported} of {result.total} rows imported</div>
            {result.skipped > 0 && <div className="warn">{result.skipped} row{result.skipped === 1 ? '' : 's'} skipped — see validation summary</div>}
            {result.failed.map((f) => <div key={f.line} className="cell-sub">Row {f.line}: {f.error}</div>)}
          </div>
        )}

        {rows && (
          <>
            <div className="import-summary">
              <b>{fileName}</b> · {rows.length} rows · <span className="ok">{valid} valid</span> · <span className={invalid ? 'bad' : ''}>{invalid} with errors</span>
            </div>
            <div className="table-scroll import-table">
              <table className="data static">
                <thead><tr><th className="r">Row</th><th>Equipment</th><th>Supplier</th><th>Price Date</th><th>Validation</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.line}>
                      <td className="r">{r.line}</td>
                      <td>{r.equipment || '—'}</td>
                      <td>{r.supplier || '—'}</td>
                      <td className="nowrap">{r.priceDate || '—'}</td>
                      <td>{r.errors.length ? <span className="text-bad">{r.errors.join('; ')}</span> : <StatusPill tone="ok">Valid</StatusPill>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </Drawer>
  )
}
