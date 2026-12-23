// Offers & Evaluation: FR-11 (#84140), FR-12a (#84763), FR-12b (#81277).
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Boxes, Building2, ChevronDown, CircleAlert, CircleCheck, ClipboardCheck, Globe, Hospital, Hourglass, Lock, Paperclip, Plus, Scale, Search, Send, ShieldCheck, Target, Trophy } from 'lucide-react'
import { useProjects } from '../data/projectStore'
import { Currency, OFFER_STATUS, OfferStatus, PRICE_STATUS, label, today } from '../data/choices'
import { listRates, type FxRate } from '../data/fxRates'
import { listPrices, money, type PriceRecord } from '../data/prices'
import {
  DECISION, Decision, GATE_PASS, MAX_OFFER_FILE_BYTES, OFFER_FOR, OfferFor, REQUIRED_OFFER_MSG, SubmittedByRole, TechDocsStatus, itemKey, listAllOffers, listCriteria,
  getUser, listEvaluations, loadAccess, rankGroup, saveEvaluation, scoreState, searchUsers, submitOffer,
  type Access, type Answers, type Criterion, type Evaluation, type Offer, type Ranked, type UserRef,
} from '../data/offers'
import { deptTitle, type BusinessUnitRef, type Project, type ProjectTree } from '../data/types'
import { listAllReferences } from '../data/reference'
import { listBusinessUnits, listDepartmentMasters, loadProjectTree } from '../data/repo'
import type { Reference } from '../data/workspace'
import type { PageId } from '../screens'
import { Drawer, EmptyState, StatusPill, type Tone } from '../components/ui'
import { ChoiceSelect, Field } from '../components/form'
import { useToast } from '../components/hooks'

const errText = (e: unknown) => (e as Error).message
const statusTone = (s?: number): Tone => (s === OFFER_STATUS.Approved ? 'ok' : s === OFFER_STATUS.Rejected ? 'bad' : 'warn')
const decisionTone = (d?: number): Tone => (d === DECISION.Approved ? 'ok' : d === DECISION.Rejected ? 'bad' : d === DECISION.Clarification ? 'warn' : d === DECISION.Stage1Passed ? 'info' : 'none')

interface LineOption { id: string; refId?: string; label: string; name: string }

/** Accepted offers each equipment needs before its sourcing is complete. */
const TARGET = 3
interface EquipGroup {
  key: string; name: string; sub: string; capex: boolean; rows: Ranked[]
  accepted: number; pending: number; rejected: number; mine: number
}
/** Brand + Model identify a product across offers; both are needed to match. */
const productKey = (brand: string, model: string) => {
  const b = brand.trim().toLowerCase().replace(/\s+/g, ' '), m = model.trim().toLowerCase().replace(/\s+/g, ' ')
  return b && m ? `${b}|${m}` : ''
}
interface RejectedHit { offer: Offer; reason: string }
/** Equipment lines of a project tree, labelled "Equipment — Department · Room". */
function lineOptions(tree: ProjectTree): LineOption[] {
  const roomById = new Map(tree.rooms.map((r) => [r.id, r]))
  const deptById = new Map(tree.departments.map((d) => [d.id, d]))
  return tree.lines.filter((l) => !l.isRemoved).map((l) => {
    const room = roomById.get(l.roomId)
    const dept = room ? deptById.get(room.projectDepartmentId) : undefined
    return { id: l.id, refId: l.refId, name: l.name, label: `${l.name} — ${dept ? deptTitle(dept) : ''} · ${room?.roomMark ?? ''}` }
  }).sort((a, b) => a.label.localeCompare(b.label))
}
const equipKey = (o: Offer) => (o.offerFor === OFFER_FOR.Capex ? itemKey(o) : o.refId ? `ref:${o.refId}` : itemKey(o))

export function OffersEvaluation({ onNavigate }: { onNavigate: (p: PageId) => void }) {
  const { project, projects, tree } = useProjects()
  const [access, setAccess] = useState<Access>()
  const [offers, setOffers] = useState<Offer[]>()
  const [criteria, setCriteria] = useState<Criterion[]>([])
  const [evals, setEvals] = useState<Evaluation[]>([])
  const [prices, setPrices] = useState<PriceRecord[]>([])
  const [loadErr, setLoadErr] = useState<string>()
  const [tab, setTab] = useState<'offers' | 'ranking'>('offers')
  const [stream, setStream] = useState<'all' | 'project' | 'capex'>('all')
  const [scope, setScope] = useState<'all' | 'mine'>('all')
  const [focus, setFocus] = useState<'all' | 'met' | 'short' | 'pending'>('all')
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [refs, setRefs] = useState<Reference[]>([])
  const [deptNames, setDeptNames] = useState<Map<string, string>>(new Map())
  const [rates, setRates] = useState<FxRate[]>([])
  const [units, setUnits] = useState<BusinessUnitRef[]>([])
  const [q, setQ] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitKey, setSubmitKey] = useState(0)
  const [evaluating, setEvaluating] = useState<Offer>()
  const { toast, node: toastNode } = useToast()

  useEffect(() => {
    let alive = true
    loadAccess().then((a) => { if (alive) setAccess(a) }).catch((e) => { if (alive) setAccess({ roles: [], canSubmit: false, canEvaluate: false, note: errText(e) }) })
    Promise.all([listAllOffers(), listCriteria(), listEvaluations(), listPrices()])
      .then(([o, c, e, p]) => { if (alive) { setOffers(o); setCriteria(c); setEvals(e); setPrices(p.filter((x) => x.status === PRICE_STATUS.Approved)) } })
      .catch((e) => { if (alive) setLoadErr(errText(e)) })
    // Names for equipment offered in other projects: reference equipment and its department.
    Promise.all([listAllReferences(), listDepartmentMasters()])
      .then(([r, d]) => { if (alive) { setRefs(r); setDeptNames(new Map(d.map((x) => [x.id, x.name]))) } })
      .catch(() => { /* names fall back to the offer's own item */ })
    listRates().then((r) => { if (alive) setRates(r) }).catch(() => { /* only breaks a tie between offers in different currencies */ })
    listBusinessUnits().then((b) => { if (alive) setUnits(b) }).catch(() => { /* the CAPEX form says none could be loaded */ })
    return () => { alive = false }
  }, [])

  // Project equipment lines this project's offers can target.
  const lines: LineOption[] = useMemo(() => lineOptions(tree), [tree])
  const lineById = useMemo(() => new Map(lines.map((l) => [l.id, l])), [lines])
  const evalByOffer = useMemo(() => new Map(evals.map((e) => [e.offerId, e])), [evals])
  // Mandatory gate criteria (Technical specifications, End User feedback): their scores show in the offers list.
  const gateCriteria = useMemo(() => criteria.filter((c) => c.gate).sort((a, b) => a.order - b.order), [criteria])
  const shortName = (name: string) => /technical/i.test(name) ? 'Technical' : /end user/i.test(name) ? 'End User' : name

  const refById = useMemo(() => new Map(refs.map((r) => [r.id, r])), [refs])
  // Rejected offers by Brand + Model, across every project: a new offer for the same product is flagged.
  const rejectedByProduct = useMemo(() => {
    const m = new Map<string, RejectedHit[]>()
    for (const o of offers ?? []) {
      const k = productKey(o.brand, o.model)
      if (!k || o.status !== OFFER_STATUS.Rejected) continue
      m.set(k, [...(m.get(k) ?? []), { offer: o, reason: evalByOffer.get(o.id)?.note ?? '' }])
    }
    return m
  }, [offers, evalByOffer])
  const rejectedBefore = (o: Offer) => (rejectedByProduct.get(productKey(o.brand, o.model)) ?? []).filter((h) => h.offer.id !== o.id)
  const itemLabel = (o: Offer) => (o.offerFor === OFFER_FOR.Capex ? `CAPEX ${o.capexLine}`
    : lineById.get(o.lineId ?? '')?.label ?? (o.refId && refById.get(o.refId)?.name) ?? 'Project equipment (other project)')
  const isMine = (o: Offer) => (!!o.projectId && o.projectId === project?.id) || (!!o.lineId && lineById.has(o.lineId))
  // Scope: every project's offers (grouped per equipment), or only this project's, plus CAPEX offers (not project-bound).
  const scoped = (offers ?? []).filter((o) => o.offerFor === OFFER_FOR.Capex || scope === 'all' || isMine(o))
  const streamed = scoped.filter((o) => stream === 'all' || (stream === 'capex' ? o.offerFor === OFFER_FOR.Capex : o.offerFor === OFFER_FOR.Project))
  const pending = scoped.filter((o) => o.status === OFFER_STATUS.Pending).length

  // Per equipment: reference equipment across projects, else the manual line, else the CAPEX line.
  const equipment = useMemo(() => {
    const m = new Map<string, Offer[]>()
    for (const o of streamed) { const k = equipKey(o); m.set(k, [...(m.get(k) ?? []), o]) }
    return [...m.entries()].map(([key, list]): EquipGroup => {
      const o = list[0]
      const ref = o.refId ? refById.get(o.refId) : undefined
      const line = lineById.get(o.lineId ?? '')
      const name = o.offerFor === OFFER_FOR.Capex ? o.capexLine || 'CAPEX line' : ref?.name || line?.name || 'Manual line (other project)'
      const sub = o.offerFor === OFFER_FOR.Capex ? 'CAPEX replacement plan'
        : ref ? [deptNames.get(ref.departmentId), ref.refCode].filter(Boolean).join(' · ') : 'Manual line'
      const accepted = list.filter((x) => x.status === OFFER_STATUS.Approved).length
      return {
        key, name, sub, capex: o.offerFor === OFFER_FOR.Capex, rows: rankGroup(list, evalByOffer, rates), accepted,
        pending: list.filter((x) => x.status === OFFER_STATUS.Pending || x.status === OFFER_STATUS.Clarification).length,
        rejected: list.filter((x) => x.status === OFFER_STATUS.Rejected).length, mine: list.filter(isMine).length,
      }
    }).sort((a, b) => Number(a.accepted >= TARGET) - Number(b.accepted >= TARGET) || a.name.localeCompare(b.name))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offers, evals, lines, refs, deptNames, scope, stream, rates])
  const metCount = equipment.filter((g) => g.accepted >= TARGET).length
  const pendingEquip = equipment.filter((g) => g.pending > 0).length
  const acceptedOffers = equipment.reduce((s, g) => s + g.accepted, 0)
  const needle = q.trim().toLowerCase()
  const shown = equipment
    .filter((g) => focus === 'all' || (focus === 'met' ? g.accepted >= TARGET : focus === 'short' ? g.accepted < TARGET : g.pending > 0))
    .filter((g) => !needle || g.name.toLowerCase().includes(needle) || g.sub.toLowerCase().includes(needle)
      || g.rows.some(({ offer: o }) => [o.reference, o.supplier, o.brand, o.model].some((s) => s.toLowerCase().includes(needle))))
  const toggleOpen = (k: string) => setOpen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const groups = equipment.map((g) => ({ key: g.key, label: g.name, sub: g.sub, rows: g.rows }))

  if (!project) {
    return (
      <div className="page">
        <h1 className="page-title">Offers &amp; Evaluation</h1>
        <section className="table-card">
          <EmptyState icon={<Hospital />} title="No project selected" action={<button className="btn btn-primary" onClick={() => onNavigate('intake')}><Plus /> Create a project</button>}>
            Select a project to submit and evaluate supplier offers for its equipment.
          </EmptyState>
        </section>
      </div>
    )
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Offers &amp; Evaluation</h1>
          <p className="page-sub">Supplier offers for {project.name} equipment and CAPEX replacement lines, the Biomedical mandatory gate, full evaluation and ranking.</p>
        </div>
        <div className="page-actions">
          {access && (
            <span className="role-pill" title={access.note}>
              <ShieldCheck size={14} /> {access.roles.length ? access.roles.map((r) => r.replace('Tender ', '')).join(' · ') : 'No Tender role'}
            </span>
          )}
          <button className="btn btn-primary" onClick={() => { setSubmitting(true); setSubmitKey((k) => k + 1) }} disabled={!access}><Send /> Submit Offer</button>
        </div>
      </div>

      {access?.note && <div className="card-msg">{access.note}</div>}
      {loadErr && <div className="form-error" role="alert">{loadErr}</div>}

      <div className="segmented tabs-main" role="tablist">
        <button className={tab === 'offers' ? 'on' : ''} onClick={() => setTab('offers')}>Offers ({scoped.length}){pending ? ` · ${pending} pending` : ''}</button>
        <button className={tab === 'ranking' ? 'on' : ''} onClick={() => setTab('ranking')}>Total Evaluation &amp; Ranking</button>
      </div>

      {tab === 'offers' && (
        <>
          <div className="offers-toolbar">
            <div className="segmented" role="tablist" aria-label="Which projects">
              <button className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}><Globe size={14} /> All projects</button>
              <button className={scope === 'mine' ? 'on' : ''} onClick={() => setScope('mine')}><Hospital size={14} /> {project.name} only</button>
            </div>
            <div className="segmented" role="tablist" aria-label="Offer type">
              {(['all', 'project', 'capex'] as const).map((s) => (
                <button key={s} className={stream === s ? 'on' : ''} onClick={() => setStream(s)}>{s === 'all' ? 'All' : s === 'project' ? 'Project equipment' : 'CAPEX replacement'}</button>
              ))}
            </div>
          </div>

          <div className="kpis">
            <OfferKpi icon={<Boxes />} tone="accent" label="Equipment with offers" value={equipment.length} sub={`${streamed.length} offers · target ${TARGET} accepted each`} active={focus === 'all'} onClick={() => setFocus('all')} />
            <OfferKpi icon={<Target />} tone="ok" label="Target reached" value={metCount} sub={`${TARGET}+ accepted offers`} active={focus === 'met'} onClick={() => setFocus(focus === 'met' ? 'all' : 'met')}
              meter={equipment.length ? metCount / equipment.length : 0} />
            <OfferKpi icon={<CircleAlert />} tone="bad" label="Below target" value={equipment.length - metCount} sub={`Fewer than ${TARGET} accepted`} active={focus === 'short'} onClick={() => setFocus(focus === 'short' ? 'all' : 'short')} />
            <OfferKpi icon={<Hourglass />} tone="warn" label="Awaiting evaluation" value={pendingEquip} sub={`${pending} offer${pending === 1 ? '' : 's'} pending · ${acceptedOffers} accepted`} active={focus === 'pending'} onClick={() => setFocus(focus === 'pending' ? 'all' : 'pending')} />
          </div>

          <section className="table-card">
            <div className="card-head">
              <div>
                <h2 className="section-title" style={{ margin: 0 }}>Offers per equipment</h2>
                <div className="page-sub">{scope === 'all' ? 'Every project’s offers for the same equipment together' : `Offers submitted for ${project.name}`}, plus CAPEX lines. Click an equipment to see its offers.</div>
              </div>
              <label className="table-search"><Search /><input className="input" placeholder="Search equipment, supplier, reference…" value={q} onChange={(e) => setQ(e.target.value)} /></label>
            </div>
            {!offers && !loadErr && <div className="dropdown-empty">Loading…</div>}
            {offers && shown.length === 0 && (
              <EmptyState icon={<ClipboardCheck />} title={scoped.length ? 'No matching equipment' : 'No offers yet'}>
                {!scoped.length && 'Supply Chain or Commercial submits supplier offers here; Biomedical evaluates them.'}
              </EmptyState>
            )}
            <div className="equip-offers">
              {shown.map((g) => {
                const isOpen = open.has(g.key)
                const met = g.accepted >= TARGET
                const top = g.rows.find((r) => r.rank === 1)
                return (
                  <div key={g.key} className={`eo-item${isOpen ? ' open' : ''}${met ? ' met' : ''}`}>
                    <button type="button" className="eo-head" onClick={() => toggleOpen(g.key)} aria-expanded={isOpen}>
                      <ChevronDown className="eo-chev" />
                      <span className={`kpi-icon tint-${g.capex ? 'info' : 'accent'}`}>{g.capex ? <ClipboardCheck /> : <Boxes />}</span>
                      <span className="eo-name">
                        <b>{g.name}</b>
                        <span className="cell-sub">{g.sub}{scope === 'all' && g.mine > 0 && !g.capex ? ` · ${g.mine} from ${project.name}` : ''}</span>
                      </span>
                      <span className="eo-progress" title={`${g.accepted} of ${TARGET} accepted offers`}>
                        <span className="eo-dots" aria-hidden="true">
                          {Array.from({ length: Math.max(TARGET, g.accepted) }, (_, i) => <span key={i} className={i < g.accepted ? 'on' : ''} />)}
                        </span>
                        <span className={`eo-count ${met ? 'ok' : ''}`}>{met ? <CircleCheck size={14} /> : null}{g.accepted} / {TARGET} accepted</span>
                      </span>
                      <span className="eo-stats">
                        <span><b>{g.rows.length}</b> offers</span>
                        {g.pending > 0 && <StatusPill tone="warn">{g.pending} pending</StatusPill>}
                        {g.rejected > 0 && <StatusPill tone="bad">{g.rejected} rejected</StatusPill>}
                      </span>
                      <span className="eo-top">
                        {top ? <><span className="cell-sub">Top ranked</span><b>{top.offer.supplier}</b><span className="cell-sub">{top.offer.unitPrice != null ? money(top.offer.unitPrice, top.offer.currency) : ''}</span></>
                          : <span className="cell-sub">No eligible offer yet</span>}
                      </span>
                    </button>
                    {isOpen && (
                      <div className="table-scroll eo-body">
                        <table className="data static">
                          <thead><tr><th className="r">Rank</th><th>Offer</th><th>For</th><th>Supplier</th><th className="r">Qty</th><th className="r">Unit Price</th><th>Status</th>
                            {gateCriteria.map((c) => <th key={c.id} className="r" title={`${c.name} (mandatory gate, out of 5)`}>{shortName(c.name)}</th>)}
                            <th>Evaluation</th><th /></tr></thead>
                          <tbody>
                            {g.rows.map(({ offer: o, rank }) => {
                              const e = evalByOffer.get(o.id)
                              return (
                                <tr key={o.id} className={rank === 1 ? 'rank-first' : ''}>
                                  <td className="r">{rank != null ? <span className={`rank-badge${rank === 1 ? ' gold' : ''}`} aria-label={`Rank ${rank}`}>{rank === 1 ? <Trophy /> : rank}</span> : <span className="cell-sub">—</span>}</td>
                                  <td><div className="cell-name">{o.reference}</div><div className="cell-sub">{o.offerDate} · {label(SubmittedByRole, o.submittedByRole) || '—'}</div></td>
                                  <td><div>{isMine(o) || o.offerFor === OFFER_FOR.Capex ? itemLabel(o) : o.projectName || 'Other project'}</div>
                                    <div className="cell-sub">{o.offerFor === OFFER_FOR.Capex ? o.businessUnitName || label(OfferFor, o.offerFor) : o.projectName || label(OfferFor, o.offerFor)}
                                      {o.attachmentName && <span title={o.attachmentName}> · <Paperclip size={11} /></span>}</div></td>
                        <td><div>{o.supplier}</div><div className="cell-sub">{[o.brand, o.model].filter(Boolean).join(' · ') || '—'}</div>
                          {(() => {
                            const hits = o.status === OFFER_STATUS.Rejected ? [] : rejectedBefore(o)
                            return hits.length > 0 && (
                              <span className="rejected-flag" title={hits.map((h) => `${h.offer.reference} · ${h.offer.supplier} · ${h.offer.offerDate}${h.reason ? ` — ${h.reason}` : ''}`).join('\n')}>
                                <CircleAlert size={12} /> Rejected before{hits.length > 1 ? ` ×${hits.length}` : ''}
                              </span>
                            )
                          })()}
                        </td>
                        <td className="r">{o.quantity ?? '—'}</td>
                        <td className="r nowrap">{o.unitPrice != null ? money(o.unitPrice, o.currency) : '—'}</td>
                        <td><StatusPill tone={statusTone(o.status)}>{label(OfferStatus, o.status)}</StatusPill></td>
                        {gateCriteria.map((c) => {
                          const a = e?.answers[c.id]
                          return (
                            <td key={c.id} className="r nowrap">
                              {a && 'score' in a
                                ? <span className={`gate-score ${a.score >= GATE_PASS ? 'ok' : 'bad'}`}><b>{a.score}</b><span className="cell-sub"> / 5</span></span>
                                : a ? <span className="cell-sub">N/A</span> : <span className="cell-sub">—</span>}
                            </td>
                          )
                        })}
                        <td>
                          {e ? <><StatusPill tone={decisionTone(e.decision)}>{label(Decision, e.decision)}</StatusPill>
                            <div className="cell-sub">{e.overallScore != null ? `${e.overallScore.toFixed(1)} / 100` : e.gateScore != null ? `Gate ${e.gateScore.toFixed(2)} / 5` : ''}</div></>
                            : <span className="cell-sub">Not started</span>}
                        </td>
                        <td className="r">
                          {access?.canEvaluate
                            ? <button className="btn btn-ghost" onClick={() => setEvaluating(o)}><Scale /> {e ? 'Open evaluation' : 'Evaluate'}</button>
                            : <span className="cell-sub" title="Biomedical Engineers evaluate offers"><Lock size={12} /> Biomedical</span>}
                        </td>
                      </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        </>
      )}

      {tab === 'ranking' && (
        <div className="ws-detail">
          {groups.length === 0 && <section className="table-card"><EmptyState icon={<Trophy />} title="Nothing to rank yet">Offers appear here grouped by the item they were submitted for.</EmptyState></section>}
          {groups.map((g) => (
            <section className="table-card" key={g.key}>
              <div className="card-head">
                <span className="kpi-icon tint-accent"><Trophy /></span>
                <div style={{ minWidth: 0 }}>
                  <h2 className="section-title" style={{ margin: 0 }}>{g.label}</h2>
                  <div className="page-sub">{g.sub ? `${g.sub} · ` : ''}{g.rows.length} offer{g.rows.length === 1 ? '' : 's'} · ranked only against each other</div>
                </div>
              </div>
              <div className="table-scroll">
                <table className="data static">
                  <thead><tr><th className="r">Rank</th><th>Offer</th><th>Supplier</th><th className="r">Unit Price</th><th className="r">Gate</th><th className="r">Score</th><th>Decision</th><th>Recommendation</th></tr></thead>
                  <tbody>
                    {g.rows.map((r) => (
                      <tr key={r.offer.id} className={r.rank === 1 ? 'rank-first' : ''}>
                        <td className="r">
                          {r.rank != null
                            ? <span className={`rank-badge${r.rank === 1 ? ' gold' : ''}`} aria-label={`Rank ${r.rank}`}>{r.rank === 1 ? <Trophy /> : r.rank}</span>
                            : <span className="cell-sub">—</span>}
                        </td>
                        <td className="cell-name">{r.offer.reference}</td>
                        <td>{r.offer.supplier}</td>
                        <td className="r nowrap">{r.offer.unitPrice != null ? money(r.offer.unitPrice, r.offer.currency) : '—'}</td>
                        <td className="r">{r.evaluation?.gateScore != null ? r.evaluation.gateScore.toFixed(2) : '—'}</td>
                        <td className="r">
                          {r.evaluation?.overallScore != null ? (
                            <span className="score-cell">
                              <b>{r.evaluation.overallScore.toFixed(1)}</b>
                              <span className="score-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, r.evaluation.overallScore)}%` }} /></span>
                            </span>
                          ) : '—'}
                        </td>
                        <td>{r.evaluation ? <StatusPill tone={decisionTone(r.evaluation.decision)}>{label(Decision, r.evaluation.decision)}</StatusPill> : '—'}</td>
                        <td>{r.recommendation}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      )}

      <SubmitOfferDrawer
        key={`s${submitKey}`} open={submitting} access={access} lines={lines} projects={projects} currentProjectId={project.id} units={units}
        rejectedByProduct={rejectedByProduct} onClose={() => setSubmitting(false)}
        onSubmitted={(o) => { setOffers((l) => [o, ...(l ?? [])]); setSubmitting(false); setTab('offers'); toast('Offer submitted for technical evaluation') }}
      />
      {evaluating && (
        <EvaluationDrawer
          key={evaluating.id} offer={evaluating} itemLabel={itemLabel(evaluating)} criteria={criteria} existing={evalByOffer.get(evaluating.id)} prices={prices}
          onClose={() => setEvaluating(undefined)}
          onSaved={(res) => {
            setEvals((l) => [...l.filter((e) => e.offerId !== res.evaluation.offerId), res.evaluation])
            setOffers((l) => (l ?? []).map((o) => (o.id === evaluating.id ? { ...o, status: res.offerStatus } : o)))
            if (res.price) setPrices((l) => [res.price!, ...l])
            setEvaluating(undefined)
            toast(res.message)
          }}
        />
      )}
      {toastNode}
    </div>
  )
}

/* ---------- FR-11: submit offer ---------- */

function SubmitOfferDrawer({ open, access, lines, projects, currentProjectId, units, rejectedByProduct, onClose, onSubmitted }: {
  open: boolean; access?: Access; lines: LineOption[]; projects: Project[]; currentProjectId: string; units: BusinessUnitRef[]
  rejectedByProduct: Map<string, RejectedHit[]>; onClose: () => void; onSubmitted: (o: Offer) => void
}) {
  const [f, setF] = useState({
    offerFor: String(OFFER_FOR.Project), projectId: currentProjectId, line: '', capex: '', unit: '', supplier: '', brand: '', model: '', currency: String(932100001), qty: '', price: '',
    date: today(), reference: '', docs: '932100000', role: access?.submitRole != null ? String(access.submitRole) : '',
  })
  const [err, setErr] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [file, setFile] = useState<File>()
  const fileInput = useRef<HTMLInputElement>(null)
  const set = (k: keyof typeof f, v: string) => { setF((x) => ({ ...x, [k]: v })); setErr(undefined) }
  const close = () => { if (!busy) onClose() }
  const blocked = !!access && !access.canSubmit
  const project = Number(f.offerFor) === OFFER_FOR.Project

  // Equipment lines of the chosen project: the current one is already loaded, any other is loaded on demand.
  const [other, setOther] = useState<{ projectId: string; lines?: LineOption[]; error?: string }>()
  const isCurrent = f.projectId === currentProjectId
  useEffect(() => {
    if (isCurrent || !f.projectId) return
    let alive = true
    loadProjectTree(f.projectId).then((t) => { if (alive) setOther({ projectId: f.projectId, lines: lineOptions(t) }) })
      .catch((e) => { if (alive) setOther({ projectId: f.projectId, error: errText(e) }) })
    return () => { alive = false }
  }, [f.projectId, isCurrent])
  const loaded = other?.projectId === f.projectId ? other : undefined
  const projLines = isCurrent ? lines : loaded?.lines ?? []
  const linesLoading = !isCurrent && !loaded

  const pickFile = (fl?: File) => {
    setErr(undefined)
    if (fl && fl.size > MAX_OFFER_FILE_BYTES) { setErr('The document exceeds the 10 MB limit'); setFile(undefined); if (fileInput.current) fileInput.current.value = ''; return }
    setFile(fl)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (blocked) { setErr('You do not have permission to submit an offer'); return } // AC-04
    if (project && !f.projectId) { setErr('Select the project this offer is for'); return }
    if (project && !f.line) { setErr('Select the project equipment line this offer is for'); return }
    if (!project && !f.capex.trim()) { setErr('Enter the CAPEX Plan Line (e.g. CX-2026-014)'); return }
    if (!project && !f.unit) { setErr('Select the business unit this CAPEX offer is for'); return }
    if (!f.supplier.trim() || !f.currency || !f.qty || !f.price || !f.date || !f.reference.trim()) { setErr(REQUIRED_OFFER_MSG); return } // AC-03
    if (!f.role) { setErr('Select whether this offer is submitted by Supply Chain or Commercial'); return }
    setBusy(true)
    try {
      const line = projLines.find((l) => l.id === f.line)
      onSubmitted(await submitOffer({
        offerFor: Number(f.offerFor), lineId: project ? f.line : undefined, refId: project ? line?.refId : undefined, capexLine: f.capex,
        projectId: f.projectId, projectName: projects.find((p) => p.id === f.projectId)?.name,
        businessUnitId: f.unit || undefined, businessUnitName: units.find((u) => u.id === f.unit)?.name,
        supplier: f.supplier, brand: f.brand, model: f.model, currency: Number(f.currency), quantity: Number(f.qty), unitPrice: Number(f.price),
        offerDate: f.date, reference: f.reference, techDocs: Number(f.docs), submittedByRole: Number(f.role),
      }, file))
    } catch (ex) { setErr(errText(ex)) } finally { setBusy(false) }
  }

  return (
    <Drawer open={open} title="Submit Offer" icon={<Send />} onClose={close} footer={<>
      <button className="btn" type="button" onClick={close} disabled={busy}>Cancel</button>
      <button className="btn btn-primary" type="submit" form="offer-form" disabled={busy || blocked}>{busy ? 'Submitting…' : 'Submit Offer'}</button>
    </>}>
      {blocked && <div className="form-error" role="alert" style={{ marginBottom: 14 }}><Lock size={13} /> You do not have permission to submit an offer</div>}
      <form id="offer-form" className="form-grid" onSubmit={submit} noValidate>
        <fieldset disabled={blocked} className="plain-fieldset form-grid">
          <Field label="Offer For" required><ChoiceSelect value={f.offerFor} onChange={(v) => set('offerFor', v || String(OFFER_FOR.Project))} map={OfferFor} /></Field>
          {project ? (
            <>
              <Field label="Project" required hint={isCurrent ? 'The project you are working on' : undefined}>
                <select className="input" value={f.projectId} onChange={(e) => setF((x) => ({ ...x, projectId: e.target.value, line: '' }))}>
                  <option value="">Select the project…</option>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Field>
              <Field label="Project Equipment Line" required hint={loaded?.error}>
                <select className="input" value={f.line} onChange={(e) => set('line', e.target.value)} disabled={linesLoading}>
                  <option value="">{linesLoading ? 'Loading equipment…' : projLines.length ? 'Select the equipment line…' : 'No equipment planned in this project'}</option>
                  {projLines.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
                </select>
              </Field>
            </>
          ) : (
            <>
              <Field label="Business Unit" required hint={units.length ? 'The business unit this CAPEX replacement is for' : 'No business units could be loaded'}>
                <select className="input" value={f.unit} onChange={(e) => set('unit', e.target.value)}>
                  <option value="">Select the business unit…</option>
                  {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </Field>
              <Field label="CAPEX Plan Line" required hint="Referenced from the CAPEX application (SRS open item O-1)">
                <input className="input" value={f.capex} onChange={(e) => set('capex', e.target.value)} placeholder="CX-2026-014" maxLength={50} />
              </Field>
            </>
          )}
          <div className="form-row">
            <Field label="Supplier" required><input className="input" value={f.supplier} onChange={(e) => set('supplier', e.target.value)} maxLength={200} /></Field>
            <Field label="Offer Reference" required><input className="input" value={f.reference} onChange={(e) => set('reference', e.target.value)} placeholder="QT-1042" maxLength={200} /></Field>
          </div>
          <div className="form-row">
            <Field label="Brand"><input className="input" value={f.brand} onChange={(e) => set('brand', e.target.value)} maxLength={100} /></Field>
            <Field label="Model"><input className="input" value={f.model} onChange={(e) => set('model', e.target.value)} maxLength={100} /></Field>
          </div>
          {(() => {
            const hits = rejectedByProduct.get(productKey(f.brand, f.model)) ?? []
            return hits.length > 0 && (
              <div className="rejected-warn" role="status">
                <CircleAlert />
                <div>
                  <b>{f.brand.trim()} {f.model.trim()} was rejected before{hits.length > 1 ? ` (${hits.length} offers)` : ''}</b>
                  <ul>
                    {hits.slice(0, 4).map((h) => (
                      <li key={h.offer.id}>
                        {h.offer.reference} · {h.offer.supplier} · {h.offer.offerDate}
                        {h.reason && <span className="cell-sub"> — {h.reason}</span>}
                      </li>
                    ))}
                  </ul>
                  <span className="cell-sub">You can still submit; Biomedical will see the same flag.</span>
                </div>
              </div>
            )
          })()}
          <div className="form-row three">
            <Field label="Currency" required>
              <select className="input" value={f.currency} onChange={(e) => set('currency', e.target.value)}>
                {Object.entries(Currency).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </Field>
            <Field label="Quantity Ordered" required><input className="input" type="number" min={1} step={1} value={f.qty} onChange={(e) => set('qty', e.target.value)} /></Field>
            <Field label="Offer Unit Price" required><input className="input" type="number" min={0} step="any" value={f.price} onChange={(e) => set('price', e.target.value)} /></Field>
          </div>
          <div className="form-row">
            <Field label="Offer Date" required><input className="input" type="date" max={today()} value={f.date} onChange={(e) => set('date', e.target.value)} /></Field>
            <Field label="Technical Documents"><ChoiceSelect value={f.docs} onChange={(v) => set('docs', v)} map={TechDocsStatus} /></Field>
          </div>
          <Field label="Submitted By" required hint={access?.submitRole != null ? 'From your Tender role' : undefined}>
            <ChoiceSelect value={f.role} onChange={(v) => set('role', v)} map={SubmittedByRole} />
          </Field>
          <Field label="Offer Document" hint="Quotation, datasheet or technical file: PDF, image, Excel, Word or email. Max 10 MB.">
            <input ref={fileInput} className="input" type="file" accept=".pdf,.png,.jpg,.jpeg,.xlsx,.xls,.csv,.doc,.docx,.msg,.eml"
              onChange={(e) => pickFile(e.target.files?.[0])} />
          </Field>
        </fieldset>
        {err && !blocked && <div className="form-error" role="alert">{err}</div>}
      </form>
    </Drawer>
  )
}

/* ---------- FR-12a / FR-12b: evaluation ---------- */

function EvaluationDrawer({ offer, itemLabel, criteria, existing, prices, onClose, onSaved }: {
  offer: Offer; itemLabel: string; criteria: Criterion[]; existing?: Evaluation; prices: PriceRecord[]
  onClose: () => void; onSaved: (r: Awaited<ReturnType<typeof saveEvaluation>>) => void
}) {
  const [answers, setAnswers] = useState<Answers>(existing?.answers ?? {})
  const [endUser, setEndUser] = useState<UserRef | undefined>(existing?.endUserId ? { id: existing.endUserId, name: existing.endUserName || 'Selected user', email: '' } : undefined)
  const [decision, setDecision] = useState<number | undefined>(
    existing?.decision === DECISION.Approved || existing?.decision === DECISION.Rejected || existing?.decision === DECISION.Clarification ? existing.decision : undefined)
  const clarifying = decision === DECISION.Clarification
  const [note, setNote] = useState(existing?.note ?? '')
  const [err, setErr] = useState<string>()
  const [busy, setBusy] = useState(false)
  const st = scoreState(criteria, answers)
  const gates = criteria.filter((c) => c.gate)
  const others = criteria.filter((c) => !c.gate)

  const setAnswer = (c: Criterion, v: string) => {
    setErr(undefined)
    setAnswers((a) => ({ ...a, [c.id]: v === '' ? undefined : v === 'na' ? { na: true } : { score: Number(v.split(':')[0]) } }))
  }
  const value = (c: Criterion) => {
    const a = answers[c.id]
    if (!a) return ''
    if ('na' in a) return 'na'
    const i = c.options.findIndex((o) => o.score === a.score)
    return `${a.score}:${Math.max(i, 0)}`
  }

  const save = async () => {
    setBusy(true); setErr(undefined)
    try { onSaved(await saveEvaluation({ offer, criteria, answers, endUserId: endUser?.id, endUserName: endUser?.name, finalDecision: decision, note, prices })) }
    catch (e) { setErr(errText(e)) } finally { setBusy(false) }
  }

  const gateText = !st.gateScored ? 'Not scored' : `${st.gateScore!.toFixed(2)} / 5 · ${st.gatePassed ? 'Pass' : 'Fail'}`
  const big = st.gatePassed ? `${(st.overall ?? 0).toFixed(1)} / 100` : st.gateScored ? `${st.gateScore!.toFixed(2)} / 5` : '— / 5'
  const status = !st.gateScored ? 'Step 1: mandatory gate. A combined score of 3 / 5 or more opens the other criteria.'
    : !st.gatePassed ? `Rejected at the mandatory gate. Combined score ${st.gateScore!.toFixed(2)} / 5 is below ${GATE_PASS}. The other criteria are not evaluated.`
      : !st.complete ? `Gate passed (${st.gateScore!.toFixed(2)} / 5): score ${st.otherTotal - st.otherScored} more criteria to finalise. Unscored criteria count as 0.`
        : `All criteria scored · final technical score ${st.overall!.toFixed(1)} / 100. Choose the decision and the end user.`

  const row = (c: Criterion, locked: boolean) => {
    const a = answers[c.id]
    const pts = a && 'score' in a ? `${((a.score / 5) * c.weight).toFixed(1)} / ${c.weight}` : a ? 'N/A' : '—'
    return (
      <tr key={c.id} className={locked ? 'locked' : ''}>
        <td><div className="cell-name">{c.name}</div>{c.gate && <span className="cell-sub">Mandatory gate</span>}</td>
        <td className="r">{c.weight}</td>
        <td>
          <select className="input crit-select" value={value(c)} disabled={locked} onChange={(e) => setAnswer(c, e.target.value)}>
            <option value="">{locked ? 'Locked' : 'Select…'}</option>
            {c.options.map((o, i) => <option key={i} value={`${o.score}:${i}`}>{o.label === String(o.score) ? o.label : `${o.label} (${o.score})`}</option>)}
            {c.naAllowed && <option value="na">N/A</option>}
          </select>
        </td>
        <td className="r nowrap">{pts}</td>
      </tr>
    )
  }

  return (
    <Drawer open wide title={`Technical Evaluation — ${offer.reference}`} icon={<Scale />} onClose={() => { if (!busy) onClose() }} footer={<>
      <button className="btn" type="button" onClick={onClose} disabled={busy}>Cancel</button>
      <button className="btn btn-primary" onClick={() => void save()} disabled={busy}>
        {busy ? 'Saving…' : clarifying && st.gatePassed ? 'Save as Pending Clarification' : st.complete ? 'Save Evaluation' : 'Save Progress'}
      </button>
    </>}>
      <div className="eval-head">
        <div>
          <div className="cell-name">{itemLabel}</div>
          <div className="cell-sub">{offer.supplier} · {[offer.brand, offer.model].filter(Boolean).join(' ')} · {offer.quantity} × {offer.unitPrice != null ? money(offer.unitPrice, offer.currency) : '—'}</div>
        </div>
        <div className={`eval-score${st.gateScored && !st.gatePassed ? ' bad' : st.gatePassed ? ' ok' : ''}`}>
          <div className="eval-big">{big}</div>
          <div className="cell-sub">{st.gatePassed ? (st.complete ? 'Final technical score' : 'Provisional score') : 'Mandatory gate score'}</div>
        </div>
      </div>
      <div className={`eval-status${st.gateScored && !st.gatePassed ? ' bad' : ''}`}>
        <StatusPill tone={!st.gateScored ? 'none' : st.gatePassed ? 'ok' : 'bad'}>Mandatory gate · {gateText}</StatusPill>
        <span>{status}</span>
      </div>

      <table className="data static crit-table">
        <thead><tr><th>Step 1 — Mandatory gate</th><th className="r">Weight</th><th>Answer</th><th className="r">Points</th></tr></thead>
        <tbody>{gates.map((c) => row(c, false))}</tbody>
        <thead><tr><th>Step 2 — Other criteria ({st.otherScored} of {st.otherTotal} scored)</th><th className="r">Weight</th><th>Answer</th><th className="r">Points</th></tr></thead>
        <tbody>{others.map((c) => row(c, !st.gatePassed))}</tbody>
      </table>

      <div className="form-grid" style={{ marginTop: 16 }}>
        <Field label="End User (feedback source)" required={st.complete && !clarifying} hint="Clinical user whose feedback was used for the End User feedback criterion">
          <UserPicker value={endUser} onChange={setEndUser} />
        </Field>
        {st.gatePassed && (
          <Field label="Decision" required={st.complete}
            hint={clarifying ? 'Waiting on the supplier. The offer stays out of ranking, Price Master and Budget until you choose Approved or Rejected.'
              : st.complete ? undefined : 'Mark Pending Clarification if you need information from the supplier before finishing.'}>
            <div className="segmented">
              {st.complete && <button type="button" className={decision === DECISION.Approved ? 'on' : ''} onClick={() => setDecision(DECISION.Approved)}>Approved</button>}
              {st.complete && <button type="button" className={decision === DECISION.Rejected ? 'on' : ''} onClick={() => setDecision(DECISION.Rejected)}>Rejected</button>}
              <button type="button" className={clarifying ? 'on' : ''} onClick={() => setDecision(clarifying ? undefined : DECISION.Clarification)}>Pending Clarification</button>
            </div>
          </Field>
        )}
        <Field label="Biomedical evaluation note"><textarea className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={4000} /></Field>
        {err && <div className="form-error" role="alert">{err}</div>}
      </div>
    </Drawer>
  )
}

function UserPicker({ value, onChange }: { value?: UserRef; onChange: (u?: UserRef) => void }) {
  const [text, setText] = useState('')
  const [results, setResults] = useState<UserRef[]>()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open || text.trim().length < 2) return
    let alive = true
    const t = setTimeout(() => { searchUsers(text).then((r) => { if (alive) setResults(r) }).catch(() => { if (alive) setResults([]) }) }, 250)
    return () => { alive = false; clearTimeout(t) }
  }, [text, open])

  // An End User saved on the evaluation comes with its name only: load email and business unit once.
  const [loaded, setLoaded] = useState<UserRef>()
  const needsLoad = !!value && !value.email && !value.businessUnit
  useEffect(() => {
    if (!needsLoad || !value) return
    let alive = true
    getUser(value.id).then((u) => { if (alive) setLoaded(u) }).catch(() => { /* keep the saved name */ })
    return () => { alive = false }
  }, [needsLoad, value])
  const shown = value && needsLoad && loaded?.id === value.id ? loaded : value

  if (shown) {
    return (
      <div className="picked-user">
        <span>
          {shown.name}{shown.email && <span className="cell-sub"> · {shown.email}</span>}
          {shown.businessUnit && <div className="cell-sub"><Building2 size={12} /> {shown.businessUnit}</div>}
        </span>
        <button type="button" className="btn btn-ghost" onClick={() => { onChange(undefined); setText(''); setResults(undefined) }}>Change</button>
      </div>
    )
  }
  return (
    <div className="user-picker">
      <input className="input" placeholder="Type at least 2 letters of a name or email…" value={text} onFocus={() => setOpen(true)}
        onChange={(e) => { setText(e.target.value); setOpen(true); if (e.target.value.trim().length < 2) setResults(undefined) }} />
      {open && results && (
        <div className="user-results">
          {results.length === 0 && <div className="dropdown-empty">No matching users</div>}
          {results.map((u) => (
            <button type="button" key={u.id} onClick={() => { onChange(u); setOpen(false) }}>
              <span className="cell-name">{u.name}</span><span className="cell-sub">{[u.email, u.businessUnit].filter(Boolean).join(' · ')}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function OfferKpi({ icon, tone, label: title, value, sub, active, onClick, meter }: {
  icon: ReactNode; tone: 'accent' | 'ok' | 'warn' | 'bad'; label: string; value: number; sub: string; active: boolean; onClick: () => void; meter?: number
}) {
  return (
    <button type="button" className={`kpi kpi-filter${tone === 'accent' ? '' : ` ${tone}`}${active ? ' active' : ''}`} onClick={onClick} aria-pressed={active}>
      <div className="kpi-top"><span className={`kpi-icon tint-${tone}`}>{icon}</span><span className="kpi-label">{title}</span></div>
      <div className="kpi-value nowrap">{value}</div>
      <div className="kpi-ctx">{sub}</div>
      {meter != null && <div className="kpi-meter" aria-hidden="true"><span style={{ width: `${Math.round(meter * 100)}%` }} /></div>}
    </button>
  )
}
