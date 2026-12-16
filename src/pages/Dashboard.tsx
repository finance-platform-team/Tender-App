// FR-02 / #84134 — View Project Command Center Dashboard.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowRight, BadgeCheck, Boxes, Building, Check, CircleCheck, CircleDashed, DoorOpen, FileStack, Hash, Hospital, Info, Layers, Lock, MapPin, Plus,
  RefreshCw, ShieldCheck,
} from 'lucide-react'
import { useProjects } from '../data/projectStore'
import { APPROVAL, ApprovalStatus, Country, Currency, OFFER_STATUS, PRICE_STATUS, ProjectType, label } from '../data/choices'
import { latestApproved, listPrices, type PriceRecord } from '../data/prices'
import { buildBudget } from '../data/budget'
import { listAllOffers, type Offer } from '../data/offers'
import type { EquipmentLine } from '../data/types'
import type { PageId } from '../screens'
import { PAGE_ICONS } from '../components/pageIcons'
import { EmptyState, StatusPill, type Tone } from '../components/ui'

interface Props { onNavigate: (p: PageId) => void }

/** Why a line breaks the standards chain: no governed reference and/or no approved price. */
interface Unresolved { line: EquipmentLine; room: string; department: string; reasons: string[] }

export function Dashboard({ onNavigate }: Props) {
  const { project, projects, projectsLoading, tree, treeLoading, error, reloadTree } = useProjects()
  const [prices, setPrices] = useState<PriceRecord[]>()
  const [offers, setOffers] = useState<Offer[]>()
  useEffect(() => {
    let alive = true
    listPrices().then((p) => { if (alive) setPrices(p.filter((x) => x.status === PRICE_STATUS.Approved)) }).catch(() => { if (alive) setPrices([]) })
    listAllOffers().then((o) => { if (alive) setOffers(o) }).catch(() => { if (alive) setOffers([]) })
    return () => { alive = false }
  }, [])
  // Offer/evaluation status for this project's equipment lines (#84134).
  const offerStats = useMemo(() => {
    if (!offers) return undefined
    const lineIds = new Set(tree.lines.filter((l) => !l.isRemoved).map((l) => l.id))
    const mine = offers.filter((o) => o.lineId && lineIds.has(o.lineId))
    const count = (st: number) => mine.filter((o) => o.status === st).length
    return {
      total: mine.length, pending: count(OFFER_STATUS.Pending), clarification: count(OFFER_STATUS.Clarification),
      approved: count(OFFER_STATUS.Approved), rejected: count(OFFER_STATUS.Rejected),
    }
  }, [offers, tree])

  const stats = useMemo(() => {
    const roomById = new Map(tree.rooms.map((r) => [r.id, r]))
    const deptById = new Map(tree.departments.map((d) => [d.id, d]))
    const active = tree.lines.filter((l) => !l.isRemoved)
    const unresolved: Unresolved[] = active
      .map((l) => {
        const room = roomById.get(l.roomId)
        const dept = room ? deptById.get(room.projectDepartmentId) : undefined
        const reasons = [
          ...(!l.refId ? ['No governed reference'] : []),
          ...(prices && !latestApproved(prices, l.refId, project?.priceLockDate) ? ['No approved price'] : []),
        ]
        return { line: l, room: room?.roomMark ?? '—', department: dept?.departmentName ?? '—', reasons }
      })
      .filter((u) => u.reasons.length)
    const beds = tree.rooms.reduce((s, r) => s + r.beds, 0)
    const linked = active.filter((l) => l.refId).length
    const priced = prices ? active.filter((l) => latestApproved(prices, l.refId, project?.priceLockDate)).length : 0
    return { active, unresolved, beds, linked, priced }
  }, [tree, prices, project?.priceLockDate])
  const budget = useMemo(() => (project && prices ? buildBudget(project, tree, prices, new Map()) : undefined), [project, tree, prices])

  if (!project) {
    return (
      <div className="page">
        <Head />
        {error && <div className="form-error" role="alert">Couldn't load data from Dataverse. {error}</div>}
        <section className="table-card">
          <EmptyState
            icon={<Hospital />}
            title={projectsLoading ? 'Loading projects…' : 'No projects yet'}
            action={!projectsLoading && !projects.length && <button className="btn btn-primary" onClick={() => onNavigate('intake')}><Plus /> Create a project</button>}
          >
            {!projectsLoading && 'Create a BOQ planning project in Design Intake to see its planning progress here.'}
          </EmptyState>
        </section>
      </div>
    )
  }

  const approved = project.approvalStatus === APPROVAL.Approved
  const intakeTone: Tone = approved ? 'ok' : project.approvalStatus === APPROVAL.Returned ? 'bad' : project.approvalStatus == null ? 'none' : 'warn'
  const planningTone: Tone = stats.active.length ? 'ok' : tree.departments.length ? 'warn' : 'none'
  const pricingTone: Tone = !budget || !stats.active.length ? 'none' : budget.exceptions ? 'warn' : 'ok'
  const offersTone: Tone = !offerStats?.total ? 'none' : offerStats.pending || offerStats.clarification ? 'warn' : 'ok'
  // Readiness = share of planned lines that trace to a governed reference AND an approved price.
  const readiness = stats.active.length ? Math.round(((stats.active.length - stats.unresolved.length) / stats.active.length) * 100) : 0
  const cur = budget?.currency != null ? Currency[budget.currency] : ''
  const tones = [intakeTone, planningTone, pricingTone, offersTone]
  const doneStages = tones.filter((t) => t === 'ok').length
  const chips: { icon: ReactNode; text: string }[] = [
    { icon: <Hash />, text: project.code },
    { icon: <Hospital />, text: project.hospital },
    { icon: <MapPin />, text: label(Country, project.country) },
    { icon: <Layers />, text: label(ProjectType, project.projectType) },
    { icon: <BadgeCheck />, text: label(ApprovalStatus, project.approvalStatus) },
  ].filter((c) => c.text)

  return (
    <div className="page">
      {/* Hero: who, how ready, how much */}
      <section className="hero" aria-label="Project overview">
        <div style={{ minWidth: 0 }}>
          <div className="hero-eyebrow"><span className="live" aria-hidden="true" /> Project command center</div>
          <h1 className="hero-title">{project.name}</h1>
          <div className="hero-chips">{chips.map((c) => <span key={c.text} className="hero-chip">{c.icon}{c.text}</span>)}</div>
          <div className="hero-actions">
            <button className="btn btn-light" onClick={() => onNavigate('workspace')}>Open Project Workspace <ArrowRight /></button>
            <button className="btn" onClick={reloadTree} disabled={treeLoading}><RefreshCw className={treeLoading ? 'spin' : undefined} /> Refresh</button>
          </div>
        </div>
        <Ring pct={treeLoading ? 0 : readiness} label="Chain ready" />
        <div className="hero-budget">
          <div>
            <div className="hero-stat-label">Required total</div>
            <div className="hero-stat-value">{cur && <span className="cur">{cur}</span>}{budget ? <CountUp value={budget.requiredTotal} /> : '—'}</div>
          </div>
          <div className="hero-mini">
            <div><b><CountUp value={budget?.priced ?? 0} /></b><span>Priced lines</span></div>
            <div><b><CountUp value={budget?.exceptions ?? 0} /></b><span>Exceptions</span></div>
            <div><b><CountUp value={stats.beds} /></b><span>Beds</span></div>
          </div>
          {project.priceLockDate && (
            <div className="hero-lock"><Lock /> Prices frozen {new Date(project.priceLockDate).toLocaleDateString('en-GB', { dateStyle: 'medium' })}</div>
          )}
        </div>
      </section>

      {error && <div className="form-error" role="alert">Couldn't load data from Dataverse. {error}</div>}

      {/* AC-01: structure counts */}
      <div className="kpis">
        <CountCard icon={<Building />} label="Departments" value={tree.departments.length} loading={treeLoading} ctx="Planned in this project" onClick={() => onNavigate('workspace')} />
        <CountCard icon={<DoorOpen />} label="Rooms" value={tree.rooms.length} loading={treeLoading} ctx={treeLoading ? undefined : `${stats.beds.toLocaleString()} beds`} onClick={() => onNavigate('workspace')} />
        <CountCard
          icon={<Boxes />} label="Equipment Lines" value={stats.active.length} loading={treeLoading}
          ctx={!treeLoading && tree.lines.length > stats.active.length ? `${tree.lines.length - stats.active.length} removed by Clear Room` : `${stats.linked} linked to a governed reference`}
          onClick={() => onNavigate('workspace')}
        />
        <CountCard icon={<FileStack />} label="Source Files" value={tree.sourceFiles.length} loading={treeLoading} ctx={project.designRevision ? `Revision ${project.designRevision}` : 'No revision yet'} onClick={() => onNavigate('intake')} />
      </div>

      {/* AC-04: tender-cycle stages, one click into each stage */}
      <section aria-label="Tender cycle">
        <div className="section-head">
          <h2 className="section-title">Tender cycle</h2>
          <span className="cycle-progress">
            <span className="cycle-bar" aria-hidden="true"><span style={{ width: `${(doneStages / tones.length) * 100}%` }} /></span>
            {doneStages} of {tones.length} stages complete
          </span>
        </div>
        <div className="stepper">
          <StageCard
            n={1} page="intake" title="Design Intake" onNavigate={onNavigate} tone={intakeTone}
            status={label(ApprovalStatus, project.approvalStatus) || 'No approval status'}
            detail={`${tree.sourceFiles.length} source file${tree.sourceFiles.length === 1 ? '' : 's'}${project.designRevision ? ` · ${project.designRevision}` : ''}`}
          />
          <StageCard
            n={2} page="workspace" title="BOQ Planning" onNavigate={onNavigate} tone={planningTone}
            status={stats.active.length ? 'In progress' : tree.departments.length ? 'No equipment yet' : 'Not started'}
            detail={`${tree.departments.length} departments · ${tree.rooms.length} rooms · ${stats.active.length} lines`}
          />
          <StageCard
            n={3} page="budget" title="Pricing & Budget" onNavigate={onNavigate} tone={pricingTone}
            status={!budget ? 'Loading…' : !stats.active.length ? 'Nothing to price yet' : budget.exceptions ? `${budget.exceptions} line${budget.exceptions === 1 ? '' : 's'} missing a price` : 'All lines priced'}
            detail={budget ? `Required Total ${cur ? `${cur} ` : ''}${budget.requiredTotal.toLocaleString('en-US')}` : ''}
          />
          <StageCard
            n={4} page="offers" title="Offers & Evaluation" onNavigate={onNavigate} tone={offersTone}
            status={!offerStats ? 'Loading…' : !offerStats.total ? 'No offers yet'
              : offerStats.pending || offerStats.clarification
                ? [offerStats.pending && `${offerStats.pending} pending Biomedical evaluation`, offerStats.clarification && `${offerStats.clarification} pending clarification`].filter(Boolean).join(' · ')
                : 'All offers evaluated'}
            detail={offerStats?.total ? `${offerStats.total} offer${offerStats.total === 1 ? '' : 's'} · ${offerStats.approved} approved · ${offerStats.rejected} rejected` : 'Offers submitted against this project\'s equipment'}
          />
        </div>
      </section>

      {/* AC-03: standards-chain readiness */}
      <section className="table-card">
        <div className="readiness-head">
          <span className={`kpi-icon tint-${stats.unresolved.length ? 'warn' : stats.active.length ? 'ok' : 'none'}`}><ShieldCheck /></span>
          <div style={{ minWidth: 0 }}>
            <h2 className="section-title" style={{ margin: 0 }}>Standards-chain readiness</h2>
            <div className="page-sub">Every planned line should trace to a governed Department Equipment Reference and an Approved Price Master record.</div>
          </div>
          <StatusPill tone={treeLoading ? 'none' : stats.unresolved.length ? 'warn' : stats.active.length ? 'ok' : 'none'}>
            {treeLoading ? 'Checking…' : stats.unresolved.length ? 'Not fully ready' : stats.active.length ? 'Ready' : 'Nothing planned yet'}
          </StatusPill>
        </div>

        <div className="chain">
          <ChainStep done={approved} label="Approved design source" detail={label(ApprovalStatus, project.approvalStatus) || 'No approval status'} pct={approved ? 100 : 0} />
          <ChainStep done={stats.active.length > 0 && stats.linked === stats.active.length} label="Governed reference"
            detail={stats.active.length ? `${stats.linked} of ${stats.active.length} lines linked` : 'No lines yet'}
            pct={stats.active.length ? (stats.linked / stats.active.length) * 100 : 0} />
          <ChainStep done={stats.active.length > 0 && stats.priced === stats.active.length} label="Approved price"
            detail={!prices ? 'Checking…' : stats.active.length ? `${stats.priced} of ${stats.active.length} lines priced` : 'No lines yet'}
            pct={stats.active.length ? (stats.priced / stats.active.length) * 100 : 0} />
        </div>

        {stats.unresolved.length > 0 && (
          <>
            <div className="table-scroll">
              <table className="data">
                <thead>
                  <tr><th>Unresolved line</th><th>Room</th><th>Department</th><th>Gap</th></tr>
                </thead>
                <tbody>
                  {stats.unresolved.slice(0, 8).map((u) => (
                    <tr key={u.line.id} onClick={() => onNavigate('workspace')}>
                      <td className="cell-name">{u.line.name || 'Unnamed line'}</td>
                      <td className="nowrap">{u.room}</td>
                      <td>{u.department}</td>
                      <td><StatusPill tone="warn">{u.reasons.join(' · ')}</StatusPill></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="table-foot">
              <span>{stats.unresolved.length} unresolved line{stats.unresolved.length === 1 ? '' : 's'}{stats.unresolved.length > 8 ? ' · showing first 8' : ''}</span>
              <button className="btn btn-ghost" onClick={() => onNavigate('workspace')}>Open Project Workspace <ArrowRight /></button>
            </div>
          </>
        )}
        {!treeLoading && !stats.active.length && (
          <div className="readiness-note"><Info /> Add departments, rooms and equipment in Project Workspace to check the chain.</div>
        )}
      </section>
    </div>
  )
}

function Head({ project, sub, children }: { project?: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1 className="page-title">{project ?? 'Dashboard'}</h1>
        <p className="page-sub">{sub || 'Project command center: planning progress, tender-cycle stages and standards-chain readiness.'}</p>
      </div>
      {children && <div className="page-actions">{children}</div>}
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

/** Readiness donut; the arc grows in after mount. */
function Ring({ pct, label: text }: { pct: number; label: string }) {
  const r = 64
  const c = 2 * Math.PI * r
  const [p, setP] = useState(0)
  useEffect(() => { const id = requestAnimationFrame(() => setP(pct)); return () => cancelAnimationFrame(id) }, [pct])
  return (
    <div className="ring" role="img" aria-label={`${pct}% of planned lines are ${text.toLowerCase()}`}>
      <svg viewBox="0 0 156 156" aria-hidden="true">
        <defs>
          <linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#a7f3d0" /><stop offset="100%" stopColor="#34d399" />
          </linearGradient>
        </defs>
        <circle className="ring-track" cx="78" cy="78" r={r} fill="none" strokeWidth="12" />
        <circle className="ring-bar" cx="78" cy="78" r={r} fill="none" strokeWidth="12" strokeDasharray={c} strokeDashoffset={c * (1 - p / 100)} />
      </svg>
      <div className="ring-center">
        <div className="ring-value"><CountUp value={pct} /><small>%</small></div>
        <div className="ring-label">{text}</div>
      </div>
    </div>
  )
}

function CountCard({ icon, label, value, loading, ctx, onClick }: { icon: ReactNode; label: string; value: number; loading: boolean; ctx?: string; onClick: () => void }) {
  return (
    <button className="kpi" onClick={onClick}>
      <div className="kpi-top"><span className="kpi-icon tint-accent">{icon}</span><span className="kpi-label">{label}</span></div>
      <div className="kpi-value">{loading ? '…' : <CountUp value={value} />}</div>
      {ctx && <div className="kpi-ctx">{ctx}</div>}
    </button>
  )
}

function StageCard({ n, page, title, status, detail, tone, onNavigate }: {
  n: number; page: PageId; title: string; status: string; detail: string; tone: Tone; onNavigate: (p: PageId) => void
}) {
  const state = tone === 'ok' ? 'done' : tone === 'warn' || tone === 'bad' ? 'active' : ''
  return (
    <button className={`step ${state}`} onClick={() => onNavigate(page)} aria-label={`Step ${n}, ${title}: ${status}. Open ${title}`}>
      <span className="step-badge">{state === 'done' ? <Check /> : n}</span>
      <span className="step-icon">{PAGE_ICONS[page]}</span>
      <span className="step-title">{title}</span>
      <StatusPill tone={tone}>{status}</StatusPill>
      <span className="step-detail">{detail}</span>
      <span className="step-go">Open <ArrowRight /></span>
    </button>
  )
}

function ChainStep({ done, pending, label, detail, pct }: { done?: boolean; pending?: boolean; label: string; detail: string; pct: number }) {
  const [w, setW] = useState(0)
  useEffect(() => { const id = requestAnimationFrame(() => setW(pct)); return () => cancelAnimationFrame(id) }, [pct])
  return (
    <div className={`chain-step${done ? ' done' : ''}${pending ? ' pending' : ''}`}>
      {done ? <CircleCheck /> : <CircleDashed />}
      <div>
        <div className="chain-label">{label}</div>
        <div className="cell-sub">{detail}</div>
        <div className="chain-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label={label}><span style={{ width: `${w}%` }} /></div>
      </div>
    </div>
  )
}
