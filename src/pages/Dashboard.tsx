// FR-02 / #84134 — View Project Command Center Dashboard.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowRight, ArrowUpRight, BadgeCheck, Boxes, Building, Check, ChartColumn, DoorOpen, Gauge, Hash, Hospital, Layers, Lock, MapPin, Plus,
  RefreshCw, Scale, Wallet,
} from 'lucide-react'
import { useProjects } from '../data/projectStore'
import { activeLock, approvalLabel, isDone, Currency, OFFER_STATUS, PRICE_STATUS, ProjectType, label } from '../data/choices'
import { listPrices, type PriceRecord } from '../data/prices'
import { buildBudget } from '../data/budget'
import { listRates, type FxRate } from '../data/fxRates'
import { listAllOffers, type Offer } from '../data/offers'
import { deptTitle } from '../data/types'
import type { PageId } from '../screens'
import { PAGE_ICONS } from '../components/pageIcons'
import { EmptyState, type Tone } from '../components/ui'

interface Props { onNavigate: (p: PageId) => void }

const compact = (n: number) => n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K` : Math.round(n).toLocaleString('en-US')

export function Dashboard({ onNavigate }: Props) {
  const { project, projects, projectsLoading, tree, treeLoading, reloadTree } = useProjects()
  const [prices, setPrices] = useState<PriceRecord[]>()
  const [rates, setRates] = useState<FxRate[]>([])
  const [offers, setOffers] = useState<Offer[]>()
  const [loadErr, setLoadErr] = useState<string>()
  useEffect(() => {
    let alive = true
    Promise.all([listPrices(), listRates()]).then(([p, r]) => { if (alive) { setRates(r); setPrices(p.filter((x) => x.status === PRICE_STATUS.Approved)) } }).catch((e: Error) => { if (alive) setLoadErr(e.message) })
    listAllOffers().then((o) => { if (alive) setOffers(o) }).catch((e: Error) => { if (alive) setLoadErr(e.message) })
    return () => { alive = false }
  }, [])

  // Offers for this project's equipment (#84134).
  const offerStats = useMemo(() => {
    if (!offers || !project) return undefined
    const lineIds = new Set(tree.lines.filter((l) => !l.isRemoved).map((l) => l.id))
    const mine = offers.filter((o) => o.projectId === project.id || (o.lineId && lineIds.has(o.lineId)))
    const count = (st: number) => mine.filter((o) => o.status === st).length
    return {
      total: mine.length, pending: count(OFFER_STATUS.Pending), clarification: count(OFFER_STATUS.Clarification),
      approved: count(OFFER_STATUS.Approved), rejected: count(OFFER_STATUS.Rejected),
    }
  }, [offers, tree, project])

  // Per department: rooms, lines, required total.
  const depts = useMemo(() => {
    const roomDept = new Map(tree.rooms.map((r) => [r.id, r.projectDepartmentId]))
    return tree.departments.map((d) => ({
      id: d.id, name: deptTitle(d),
      rooms: tree.rooms.filter((r) => r.projectDepartmentId === d.id).length,
      lines: tree.lines.filter((l) => !l.isRemoved && roomDept.get(l.roomId) === d.id).length,
    }))
  }, [tree])
  const active = tree.lines.filter((l) => !l.isRemoved)
  const beds = tree.rooms.reduce((s, r) => s + r.beds, 0)
  const linked = active.filter((l) => l.refId).length
  const budget = useMemo(() => (project && prices ? buildBudget(project, tree, prices, new Map(), rates) : undefined), [project, tree, prices, rates])
  const spend = useMemo(() => {
    const m = new Map<string, number>()
    for (const b of budget?.lines ?? []) m.set(b.department, (m.get(b.department) ?? 0) + (b.requiredTotal ?? 0))
    return [...m.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value).slice(0, 8)
  }, [budget])

  if (!project) {
    return (
      <div className="page">
        <div className="page-head"><div><h1 className="page-title">Dashboard</h1><p className="page-sub">Project command center: budget, planning, pricing and offers.</p></div></div>
        <section className="table-card">
          <EmptyState
            icon={<Hospital />}
            title={projectsLoading ? 'Loading projects…' : 'No projects yet'}
            action={!projectsLoading && !projects.length && <button className="btn btn-primary" onClick={() => onNavigate('intake')}><Plus /> Create a project</button>}
          >
            {!projectsLoading && 'Create a BOQ planning project in Project Setup to see its planning progress here.'}
          </EmptyState>
        </section>
      </div>
    )
  }

  const approved = isDone(project.approvalStatus)
  const cur = budget?.currency != null ? Currency[budget.currency] : ''
  const pricedPct = active.length && budget ? Math.round((budget.priced / active.length) * 100) : 0
  const linkedPct = active.length ? Math.round((linked / active.length) * 100) : 0
  const lock = activeLock(project)

  const intakeTone: Tone = approved ? 'ok' : 'warn'
  const planningTone: Tone = active.length ? 'ok' : tree.departments.length ? 'warn' : 'none'
  const pricingTone: Tone = !budget || !active.length ? 'none' : budget.exceptions ? 'warn' : 'ok'
  const offersTone: Tone = !offerStats?.total ? 'none' : offerStats.pending || offerStats.clarification ? 'warn' : 'ok'
  const chips: { icon: ReactNode; text: string }[] = [
    { icon: <Hash />, text: project.code },
    { icon: <Hospital />, text: project.hospital },
    { icon: <MapPin />, text: project.country },
    { icon: <Layers />, text: label(ProjectType, project.projectType) },
  ].filter((c) => c.text)

  return (
    <div className="page dash">
      {loadErr && <div className="form-error" role="alert">Couldn't load data from Dataverse. {loadErr}</div>}

      <div className="dash-grid">
        {/* KPI cards */}
        <DashKpi featured icon={<Wallet />} title="Required Total" onClick={() => onNavigate('budget')}
          value={budget ? <><small>{cur}</small> <CountUp value={budget.requiredTotal} /></> : '—'}
          foot={<><b>{budget?.priced ?? 0}</b> priced · <b>{budget?.exceptions ?? 0}</b> missing a price</>}
          bars={spend.map((s) => s.value)} />
        <DashKpi icon={<Boxes />} title="Equipment Lines" onClick={() => onNavigate('workspace')}
          value={treeLoading ? '…' : <CountUp value={active.length} />}
          foot={<><b>{linkedPct}%</b> linked to the standard</>}
          bars={depts.map((d) => d.lines)} />
        <DashKpi icon={<DoorOpen />} title="Rooms" onClick={() => onNavigate('workspace')}
          value={treeLoading ? '…' : <CountUp value={tree.rooms.length} />}
          foot={<><b>{beds.toLocaleString('en-US')}</b> beds · <b>{tree.departments.length}</b> departments</>}
          bars={depts.map((d) => d.rooms)} />
        <DashKpi icon={<Scale />} title="Offers" onClick={() => onNavigate('offers')}
          value={!offerStats ? '…' : <CountUp value={offerStats.total} />}
          foot={offerStats ? <><b>{offerStats.approved}</b> accepted · <b>{offerStats.pending + offerStats.clarification}</b> pending</> : 'Loading…'}
          bars={offerStats ? [offerStats.approved, offerStats.pending, offerStats.clarification, offerStats.rejected] : []} />

        {/* Budget by department */}
        <section className="dash-card dash-chart">
          <div className="dash-card-head">
            <span className="dash-badge"><ChartColumn /></span>
            <h2>Budget by department</h2>
            <span className="dash-muted">{cur ? `${cur} · ` : ''}top {spend.length || 0}</span>
            <button className="dash-link" onClick={() => onNavigate('budget')}>Open Budget <ArrowUpRight /></button>
          </div>
          {spend.length && spend.some((s) => s.value > 0)
            ? <PillChart data={spend} currency={cur} />
            : <div className="dash-empty">{!budget ? 'Loading…' : 'No priced equipment yet. Approved prices in Price Master fill this chart.'}</div>}
        </section>

        {/* Pricing coverage gauge */}
        <section className="dash-card dash-gauge-card">
          <div className="dash-card-head">
            <span className="dash-badge"><Gauge /></span>
            <h2>Pricing coverage</h2>
          </div>
          <HalfGauge a={pricedPct} b={Math.max(0, linkedPct - pricedPct)} />
          <div className="dash-legend">
            <div><span className="dot a" />Priced<b>{pricedPct}%</b></div>
            <div><span className="dot b" />Linked, no price<b>{Math.max(0, linkedPct - pricedPct)}%</b></div>
          </div>
          <button className="dash-link center" onClick={() => onNavigate('prices')}>View Price Master</button>
        </section>

        {/* Project card */}
        <section className="dash-card dash-project">
          <div className="dash-project-top">
            <span className="dash-avatar"><Hospital /></span>
            <div style={{ minWidth: 0 }}>
              <div className="dash-muted">Project command center</div>
              <h1 className="dash-title">{project.name}</h1>
            </div>
            <span className={`dash-status${approved ? ' done' : ''}`}><BadgeCheck /> {approvalLabel(project.approvalStatus)}</span>
          </div>
          <div className="dash-chips">{chips.map((c) => <span key={c.text}>{c.icon}{c.text}</span>)}</div>
          {lock && <div className="dash-lock"><Lock /> Prices frozen {new Date(lock).toLocaleDateString('en-GB', { dateStyle: 'medium' })}</div>}
          <div className="dash-actions">
            <button className="dash-btn primary" onClick={() => onNavigate('workspace')}>Open Workspace <ArrowRight /></button>
            <button className="dash-btn" onClick={reloadTree} disabled={treeLoading}><RefreshCw className={treeLoading ? 'spin' : undefined} /> Refresh</button>
          </div>
        </section>

        {/* Tender cycle */}
        <section className="dash-card dash-cycle">
          <div className="dash-card-head">
            <span className="dash-badge"><Building /></span>
            <h2>Tender cycle</h2>
            <span className="dash-muted">{[intakeTone, planningTone, pricingTone, offersTone].filter((t) => t === 'ok').length} of 4 complete</span>
          </div>
          <div className="dash-stages">
            <Stage n={1} page="intake" title="Project Setup" tone={intakeTone} onNavigate={onNavigate}
              status={approvalLabel(project.approvalStatus)} detail={`${tree.sourceFiles.length} source file${tree.sourceFiles.length === 1 ? '' : 's'}${project.designRevision ? ` · ${project.designRevision}` : ''}`} />
            <Stage n={2} page="workspace" title="BOQ Planning" tone={planningTone} onNavigate={onNavigate}
              status={active.length ? 'In progress' : tree.departments.length ? 'No equipment yet' : 'Not started'}
              detail={`${tree.departments.length} departments · ${tree.rooms.length} rooms · ${active.length} lines`} />
            <Stage n={3} page="budget" title="Pricing & Budget" tone={pricingTone} onNavigate={onNavigate}
              status={!budget ? 'Loading…' : !active.length ? 'Nothing to price yet' : budget.exceptions ? `${budget.exceptions} missing a price` : 'All lines priced'}
              detail={budget ? `${cur ? `${cur} ` : ''}${compact(budget.requiredTotal)} required` : ''} />
            <Stage n={4} page="offers" title="Offers & Evaluation" tone={offersTone} onNavigate={onNavigate}
              status={!offerStats ? 'Loading…' : !offerStats.total ? 'No offers yet' : offerStats.pending || offerStats.clarification ? `${offerStats.pending + offerStats.clarification} awaiting evaluation` : 'All offers evaluated'}
              detail={offerStats?.total ? `${offerStats.approved} accepted · ${offerStats.rejected} rejected` : 'Offers for this project’s equipment'} />
          </div>
        </section>
      </div>
    </div>
  )
}

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Counts up to the value (ease-out, ~0.9 s); jumps straight there when motion is reduced. */
function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(0)
  const from = useRef(0)
  useEffect(() => {
    const duration = reducedMotion() ? 0 : 900
    const start = performance.now()
    const a = from.current
    let raf = 0
    const tick = (t: number) => {
      const k = duration ? Math.min(1, (t - start) / duration) : 1
      const v = a + (value - a) * (1 - Math.pow(1 - k, 3))
      setShown(v)
      if (k < 1) raf = requestAnimationFrame(tick)
      else from.current = value
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value])
  return <span className="count-up">{Math.round(shown).toLocaleString('en-US')}</span>
}

/** KPI card: icon badge, title, big value, footnote and a row of mini bars (the tallest highlighted). */
function DashKpi({ icon, title, value, foot, bars, featured, onClick }: {
  icon: ReactNode; title: string; value: ReactNode; foot: ReactNode; bars: number[]; featured?: boolean; onClick: () => void
}) {
  const shown = bars.slice(0, 7)
  const max = Math.max(1, ...shown)
  const top = shown.indexOf(Math.max(...shown))
  return (
    <button type="button" className={`dash-card dash-kpi${featured ? ' featured' : ''}`} onClick={onClick}>
      <div className="dash-kpi-top"><span className="dash-badge">{icon}</span><span className="dash-kpi-title">{title}</span></div>
      <div className="dash-kpi-value">{value}</div>
      <div className="dash-kpi-foot">
        <span>{foot}</span>
        {shown.length > 0 && (
          <span className="dash-spark" aria-hidden="true">
            {shown.map((v, i) => <span key={i} className={i === top && v > 0 ? 'hi' : ''} style={{ height: `${18 + (v / max) * 82}%` }} />)}
          </span>
        )}
      </div>
    </button>
  )
}

/** Rounded pill bars: the largest solid with its value, the rest hatched; a dot caps each bar. */
function PillChart({ data, currency }: { data: { name: string; value: number }[]; currency: string }) {
  const [grow, setGrow] = useState(false)
  useEffect(() => { const id = requestAnimationFrame(() => setGrow(true)); return () => cancelAnimationFrame(id) }, [])
  const max = Math.max(1, ...data.map((d) => d.value))
  const total = data.reduce((s, d) => s + d.value, 0)
  const ticks = [1, 0.75, 0.5, 0.25, 0]
  return (
    <div className="pill-chart" role="img" aria-label={`Budget by department: ${data.map((d) => `${d.name} ${compact(d.value)}`).join(', ')}`}>
      <div className="pill-axis" aria-hidden="true">{ticks.map((t) => <span key={t}>{compact(max * t)}</span>)}</div>
      <div className="pill-bars">
        {data.map((d, i) => {
          const h = grow ? Math.max(6, (d.value / max) * 100) : 4
          const pct = total ? Math.round((d.value / total) * 100) : 0
          return (
            <div key={d.name} className={`pill-col${i === 0 ? ' top' : ''}`} title={`${d.name}: ${currency} ${d.value.toLocaleString('en-US')} (${pct}%)`}>
              <div className="pill-track">
                <div className="pill" style={{ height: `${h}%` }}>
                  {i === 0 && <span className="pill-tip"><small>{pct}%</small>{compact(d.value)}</span>}
                  <span className="pill-dot" />
                </div>
              </div>
              <span className="pill-name">{d.name}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Half-circle gauge with two segments (a, then b), in percent. */
function HalfGauge({ a, b }: { a: number; b: number }) {
  const [p, setP] = useState({ a: 0, b: 0 })
  useEffect(() => { const id = requestAnimationFrame(() => setP({ a, b })); return () => cancelAnimationFrame(id) }, [a, b])
  const r = 80
  const len = Math.PI * r
  const seg = (from: number, to: number) => ({ strokeDasharray: `${(len * Math.max(0, to - from)) / 100} ${len}`, strokeDashoffset: `${-(len * from) / 100}` })
  return (
    <div className="half-gauge" role="img" aria-label={`${a}% of lines priced`}>
      <svg viewBox="0 0 200 112" aria-hidden="true">
        <path className="hg-track" d="M 20 100 A 80 80 0 0 1 180 100" />
        <path className="hg-b" d="M 20 100 A 80 80 0 0 1 180 100" style={seg(p.a, p.a + p.b)} />
        <path className="hg-a" d="M 20 100 A 80 80 0 0 1 180 100" style={seg(0, p.a)} />
      </svg>
      <div className="hg-value"><CountUp value={a} /><small>%</small></div>
    </div>
  )
}

function Stage({ n, page, title, status, detail, tone, onNavigate }: {
  n: number; page: PageId; title: string; status: string; detail: string; tone: Tone; onNavigate: (p: PageId) => void
}) {
  const state = tone === 'ok' ? 'done' : tone === 'warn' || tone === 'bad' ? 'active' : ''
  return (
    <button className={`dash-stage ${state}`} onClick={() => onNavigate(page)} aria-label={`Step ${n}, ${title}: ${status}. Open ${title}`}>
      <span className="dash-stage-n">{state === 'done' ? <Check /> : n}</span>
      <span className="dash-stage-icon">{PAGE_ICONS[page]}</span>
      <span className="dash-stage-body">
        <b>{title}</b>
        <span className="dash-stage-status">{status}</span>
        <span className="dash-muted">{detail}</span>
      </span>
      <ArrowUpRight className="dash-stage-go" />
    </button>
  )
}
