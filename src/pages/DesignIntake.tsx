// FR-01 / #84133 — Create New BOQ Planning Project
// FR-03 / #81267 — Register Project Setup and Approved Source in Design Intake
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  ArrowLeftRight, ArrowRight, Check, CircleCheck, CircleDashed, FolderOpen, RefreshCw, Search, File as FileIcon, FileImage, FilePlus, FileSpreadsheet, FileStack, FileText, FolderPlus, Hospital, PenTool, Plus, Save, Upload, X,
} from 'lucide-react'
import { useProjects } from '../data/projectStore'
import { APPROVAL, ApprovalStatus, Currency, ProjectType, approvalLabel, isDone, label, today } from '../data/choices'
import { MAX_SOURCE_FILE_BYTES, addSourceFile, createProject, linkProjectHospital, saveProjectSetup, type CreationMode } from '../data/writes'
import { listBusinessUnits } from '../data/repo'
import type { BusinessUnitRef, Project, SourceFile } from '../data/types'
import { fetchStoredFile, previewKind, saveStoredFile, type StoredFile } from '../data/files'
import { preloadPdfJs } from '../data/pdfjs'
import type { PageId } from '../screens'
import { Drawer, EmptyState, FileViewer, StatusPill, type Tone } from '../components/ui'
import { ChoiceSelect as Select, Field } from '../components/form'
import { useToast } from '../components/hooks'

interface Props { onNavigate: (p: PageId) => void }

/** New projects budget in USD unless the planner picks another currency. */
const DEFAULT_CURRENCY = 932100001 // USD

const approvalTone = (v?: number): Tone =>
  isDone(v) ? 'ok' : 'warn'

export function DesignIntake({ onNavigate }: Props) {
  const { project, projects, projectsLoading } = useProjects()
  const [creating, setCreating] = useState(false)
  const { toast, node: toastNode } = useToast()

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Project Setup</h1>
          <p className="page-sub">Create a BOQ planning project and register the approved setup and design source it is planned from.</p>
        </div>
        <div className="page-actions">
          <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus /> New Project</button>
        </div>
      </div>

      {projects.length > 0 && <AllProjects toast={toast} />}

      {!project ? (
        <section className="table-card">
          <EmptyState
            icon={<Hospital />}
            title={projectsLoading ? 'Loading projects…' : 'No projects yet'}
            action={!projectsLoading && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus /> Create a project</button>}
          >
            {!projectsLoading && 'Start a project blank, copied from an existing baseline, or with the design upload deferred.'}
          </EmptyState>
        </section>
      ) : (
        <>
          <ProjectSetup key={project.id} project={project} onNavigate={onNavigate} toast={toast} />
          <SourceFiles project={project} toast={toast} />
        </>
      )}

      <CreateProjectDrawer
        open={creating}
        projects={projects}
        onClose={() => setCreating(false)}
        onCreated={() => { setCreating(false); toast('Project created successfully') }}
      />
      {toastNode}
    </div>
  )
}

/* ---------- FR-01: create project ---------- */

const MODES: { id: CreationMode; label: string; hint: string }[] = [
  { id: 'blank', label: 'Blank Project', hint: 'Start with an empty structure and register the design now.' },
  { id: 'baseline', label: 'Copy from Baseline Project', hint: 'Copies the department / room / equipment tree only. Offers and evaluations are not copied.' },
  { id: 'later', label: 'Upload Design Later', hint: 'Create the project without a source file. You can still plan in Project Workspace.' },
]

interface CreateProps { open: boolean; projects: Project[]; onClose: () => void; onCreated: () => void }

/** Hospitals: business units tagged "Planning System"; groupings (Centers, Clinics, regions) and test units are left out. */
function useHospitals(current: string) {
  const [all, setAll] = useState<(BusinessUnitRef & { hospital: boolean })[]>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    let alive = true
    listBusinessUnits().then((u) => { if (alive) setAll(u) }).catch((e) => { if (alive) setError((e as Error).message) })
    return () => { alive = false }
  }, [])
  // The unit a project is already linked to stays listed even without the tag; with no tagged unit at all,
  // fall back to every unit that has a region rather than an empty list.
  const tagged = all?.some((u) => u.hospital)
  const units = all?.filter((u) => (tagged ? u.hospital : !!u.region) || u.id === current)
  return { units, error }
}

const NEW_HOSPITAL = '__new'

/**
 * Hospital from the Business Units list, or a new hospital that has no Business Unit yet (typed by name, id '').
 * `typed` is a hospital already saved without a Business Unit: it opens as that name until a unit is picked.
 */
function HospitalField({ value, onChange, typed, onLink }: {
  value: string; onChange: (u: BusinessUnitRef | undefined) => void; typed?: string
  /** When set, "Link to …" saves the link at once (an existing project) instead of only filling the field. */
  onLink?: (u: BusinessUnitRef) => Promise<void>
}) {
  const [linking, setLinking] = useState(false)
  const { units, error } = useHospitals(value)
  const [isNew, setIsNew] = useState(!value && !!typed)
  const [name, setName] = useState(typed ?? '')
  const region = units?.find((u) => u.id === value)?.region
  const pick = (id: string) => {
    if (id === NEW_HOSPITAL) { setIsNew(true); onChange(name.trim() ? { id: '', name: name.trim(), region: '' } : undefined); return }
    setIsNew(false)
    onChange(units?.find((u) => u.id === id))
  }
  const type = (v: string) => { setName(v); onChange(v.trim() ? { id: '', name: v.trim(), region: '' } : undefined) }
  // A typed name that is already a hospital in the list should be linked to it, not saved as a new one.
  const match = isNew ? units?.find((u) => u.name.trim().toLowerCase() === name.trim().toLowerCase()) : undefined
  // Always two fields, so the caller's grid keeps even rows: Hospital, then the new name or the region.
  return (
    <>
      <Field label="Hospital" required hint={error ?? (isNew ? 'Not a Business Unit yet: saved by name' : 'From the Business Units list')}>
        <select className="input select-below" value={isNew ? NEW_HOSPITAL : value} onChange={(e) => pick(e.target.value)} disabled={!units && !error}>
          <option value="">{!units && !error ? 'Loading…' : 'Select a business unit…'}</option>
          <option value={NEW_HOSPITAL}>+ New hospital (no Business Unit yet)</option>
          {(units ?? []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
      </Field>
      {isNew ? (
        <Field label="New Hospital Name" required hint={match ? undefined : 'Pick the Business Unit above once it exists'}>
          <input className="input" value={name} onChange={(e) => type(e.target.value)} maxLength={200} placeholder='For example "Andalusia New Capital Hospital"' autoFocus={!typed} />
          {match && (
            <div className="hospital-match" role="status">
              <span>{match.name} is already in the hospital list.</span>
              <button type="button" className="btn btn-ghost" disabled={linking} onClick={async () => {
                if (!onLink) { pick(match.id); return }
                setLinking(true)
                try { await onLink(match); setIsNew(false) } catch { /* the form shows the error */ } finally { setLinking(false) }
              }}>{linking ? 'Linking…' : `Link to ${match.name}`}</button>
            </div>
          )}
        </Field>
      ) : (
        <Field label="Region" hint="From the Business Unit">
          <input className="input" value={region ?? ''} placeholder="—" readOnly aria-readonly="true" tabIndex={-1} />
        </Field>
      )}
    </>
  )
}

function CreateProjectDrawer({ open, projects, onClose, onCreated }: CreateProps) {
  const { setProjects, selectProject } = useProjects()
  const blank = () => ({ mode: 'blank' as CreationMode, name: '', projectType: '', currency: String(DEFAULT_CURRENCY), revision: '', baselineId: '' })
  const [f, setF] = useState(blank)
  const [unit, setUnit] = useState<BusinessUnitRef>()
  const [err, setErr] = useState<string>()
  const [busy, setBusy] = useState<string>()
  const set = (k: keyof ReturnType<typeof blank>, v: string) => { setF((x) => ({ ...x, [k]: v })); setErr(undefined) }
  const close = () => { if (busy) return; setF(blank()); setUnit(undefined); setErr(undefined); onClose() }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const name = f.name.trim()
    // AC-03: required fields
    if (!name || !unit?.name.trim()) { setErr('Enter Project Name, Hospital and Creation Date to continue'); return }
    // AC-02: duplicate name (also enforced by the tnd_key_name alternate key)
    if (projects.some((p) => p.name.trim().toLowerCase() === name.toLowerCase())) { setErr(`A project named ${name} already exists`); return }
    if (!f.currency) { setErr('Select the Budget Currency: the Budget is totalled in it'); return }
    if (f.mode === 'baseline' && !f.baselineId) { setErr('Select the Source Baseline project to copy'); return }

    setBusy('Creating project…')
    try {
      const created = await createProject({
        mode: f.mode, name, businessUnit: unit, creationDate: today(), // set by the system, not editable
        projectType: f.projectType ? Number(f.projectType) : undefined,
        budgetCurrency: f.currency ? Number(f.currency) : undefined,
        designRevision: f.revision,
        baselineId: f.baselineId || undefined,
      }, setBusy)
      setProjects((list) => [...list, created].sort((a, b) => a.name.localeCompare(b.name)))
      selectProject(created.id) // AC-01: navigate to the new project
      setF(blank())
      setUnit(undefined)
      onCreated()
    } catch (ex) {
      const msg = (ex as Error).message
      setErr(/duplicate|already exists/i.test(msg) ? `A project named ${name} already exists` : msg)
    } finally {
      setBusy(undefined)
    }
  }

  return (
    <Drawer
      open={open} title="New BOQ Planning Project" icon={<FolderPlus />} onClose={close}
      footer={<>
        <button className="btn" type="button" onClick={close} disabled={!!busy}>Cancel</button>
        <button className="btn btn-primary" type="submit" form="create-project" disabled={!!busy}>{busy ? busy : 'Create Project'}</button>
      </>}
    >
      <form id="create-project" className="form-grid" onSubmit={submit} noValidate>
        <div className="field">
          <span className="field-label">Creation Mode</span>
          <div className="mode-list" role="radiogroup" aria-label="Creation Mode">
            {MODES.map((m) => (
              <label key={m.id} className={`mode-option${f.mode === m.id ? ' on' : ''}`}>
                <input type="radio" name="mode" value={m.id} checked={f.mode === m.id} onChange={() => set('mode', m.id)} />
                <span><span className="mode-label">{m.label}</span><span className="field-hint">{m.hint}</span></span>
              </label>
            ))}
          </div>
        </div>

        {f.mode === 'baseline' && (
          <Field label="Source Baseline" required>
            <select className="input" value={f.baselineId} onChange={(e) => set('baselineId', e.target.value)}>
              <option value="">Select a project…</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
        )}

        <Field label="Project Name" required>
          <input className="input" value={f.name} onChange={(e) => set('name', e.target.value)} maxLength={200} autoFocus />
        </Field>
        <div className="form-row"><HospitalField value={unit?.id ?? ''} onChange={(u) => { setUnit(u); setErr(undefined) }} /></div>
        <div className="form-row">
          <Field label="Project Type">
            <Select value={f.projectType} onChange={(v) => set('projectType', v)} map={ProjectType} />
          </Field>
          <Field label="Budget Currency" required>
            <Select value={f.currency} onChange={(v) => set('currency', v)} map={Currency} />
          </Field>
        </div>
        <div className="form-row">
          <Field label="Creation Date" hint="Set automatically to the day the project is created">
            <input className="input" type="date" value={today()} readOnly aria-readonly="true" tabIndex={-1} />
          </Field>
          <Field label="Design Revision" hint="The approved design revision this BOQ is planned from. You can set it later in Project Setup.">
            <input className="input" value={f.revision} onChange={(e) => set('revision', e.target.value)} placeholder='For example "R01"' maxLength={50} />
          </Field>
        </div>
        {err && <ScrollIntoView key={err}><div className="form-error" role="alert">{err}</div></ScrollIntoView>}
      </form>
    </Drawer>
  )
}

/** Brings a validation message into view when it appears below the fold of a drawer. */
function ScrollIntoView({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [])
  return <div ref={ref}>{children}</div>
}

/* ---------- FR-03: project setup ---------- */

function ProjectSetup({ project, onNavigate, toast }: { project: Project; onNavigate: (p: PageId) => void; toast: (t: string) => void }) {
  const { setProjects } = useProjects()
  const init = () => ({
    revision: project.designRevision, approval: String(isDone(project.approvalStatus) ? APPROVAL.Done : APPROVAL.Pending),
    currency: '',
  })
  const [f, setF] = useState(init)
  const [unit, setUnit] = useState<BusinessUnitRef>() // picked now, not saved yet
  const [saved, setSaved] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string>()
  const set = (k: keyof ReturnType<typeof init>, v: string) => { setF((x) => ({ ...x, [k]: v })); setSaved(false); setErr(undefined) }

  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!unit && !project.hospital) { setErr('Select the Hospital to continue'); return }
    if (project.budgetCurrency == null && !f.currency) { setErr('Select the Budget Currency to continue'); return }
    setBusy(true)
    try {
      const input = {
        businessUnit: unit, designRevision: f.revision,
        approvalStatus: f.approval ? Number(f.approval) : undefined,
        budgetCurrency: project.budgetCurrency == null ? Number(f.currency) : undefined,
      }
      const { priceLockDate } = await saveProjectSetup(project.id, input, project)
      setProjects((list) => list.map((p) => (p.id === project.id ? {
        ...p, ...(unit && { hospital: unit.name, businessUnitId: unit.id || undefined, country: unit.region || p.country }), designRevision: input.designRevision.trim(),
        approvalStatus: input.approvalStatus, priceLockDate, budgetCurrency: input.budgetCurrency ?? p.budgetCurrency,
      } : p)))
      setSaved(true)
      toast(priceLockDate && !project.priceLockDate ? 'Project setup saved · Budget prices are now frozen'
        : !priceLockDate && project.priceLockDate ? 'Project setup saved · back to Pending, Budget prices follow Price Master again'
          : 'Project setup saved')
    } catch (ex) {
      setErr((ex as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="table-card">
      <div className="card-head">
        <span className="kpi-icon tint-accent"><Hospital /></span>
        <div style={{ minWidth: 0 }}>
          <h2 className="section-title" style={{ margin: 0 }}>Project Details — {project.name}</h2>
          <div className="page-sub">
            {project.code ? `${project.code} · ` : ''}Created {project.creationDate ?? '—'}{project.projectType != null ? ` · ${label(ProjectType, project.projectType)}` : ''}
            {project.budgetCurrency != null ? ` · ${label(Currency, project.budgetCurrency)}` : ''}
          </div>
        </div>
        <StatusPill tone={approvalTone(project.approvalStatus)}>{approvalLabel(project.approvalStatus)}</StatusPill>
      </div>
      <SetupChecklist steps={[
        { label: 'Hospital', done: !!(project.businessUnitId || project.hospital) },
        { label: 'Design revision', done: !!project.designRevision },
        { label: 'Status Done', done: isDone(project.approvalStatus) },
      ]} />
      <form className="form-grid card-body" onSubmit={save} noValidate>
        <div className="form-row three">
          <HospitalField
            value={unit?.id ?? project.businessUnitId ?? ''} typed={project.businessUnitId ? undefined : project.hospital}
            onChange={(u) => { setUnit(u); setSaved(false); setErr(undefined) }}
            onLink={async (u) => {
              try {
                await linkProjectHospital(project.id, u)
                setUnit(undefined)
                setProjects((list) => list.map((p) => (p.id === project.id ? { ...p, hospital: u.name, businessUnitId: u.id, country: u.region || p.country } : p)))
                toast(`Hospital linked to ${u.name}`)
              } catch (ex) { setErr((ex as Error).message); throw ex }
            }}
          />
          <Field label="Project Code" hint="Assigned automatically"><input className="input" value={project.code || 'Assigned on save'} readOnly aria-readonly="true" tabIndex={-1} /></Field>
        </div>
        <div className="form-row three">
          <Field label="Design Revision" hint={f.revision ? 'The approved design revision' : 'Not set yet — enter the approved revision'}><input className="input" value={f.revision} onChange={(e) => set('revision', e.target.value)} placeholder='For example "R02"' maxLength={50} /></Field>
          <Field label="Status" hint={f.approval === String(APPROVAL.Done) ? 'Done freezes this project’s Budget prices on save' : 'Pending: Budget follows the latest approved prices'}>
            <select className="input" value={f.approval} onChange={(e) => set('approval', e.target.value)}>
              {Object.entries(ApprovalStatus).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
        </div>
        {project.budgetCurrency == null && (
          <Field label="Budget Currency" required hint="This project has none yet, so its Budget can't be totalled.">
            <Select value={f.currency} onChange={(v) => set('currency', v)} map={Currency} />
          </Field>
        )}
        {err && <div className="form-error" role="alert">{err}</div>}
        <div className="form-actions">
          <button className="btn btn-primary" type="submit" disabled={busy || saved}><Save /> {busy ? 'Saving…' : 'Save Project Setup'}</button>
          <button className="btn" type="button" onClick={() => onNavigate('workspace')} disabled={!saved} title={saved ? undefined : 'Save the project setup first'}>
            Continue to Project Workspace <ArrowRight />
          </button>
        </div>
      </form>
    </section>
  )
}

/**
 * Project switcher on the page, so changing project never depends on the top-bar dropdown.
 * Collapsed it shows only the current project; opened it is a compact, searchable, filterable list.
 */
type ProjectFilter = 'all' | 'pending' | 'done'

function AllProjects({ toast }: { toast: (t: string) => void }) {
  const { projects, project, selectProject, reloadProjects, projectsLoading } = useProjects()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<ProjectFilter>('all')
  const done = projects.filter((p) => isDone(p.approvalStatus)).length
  const needle = q.trim().toLowerCase()
  const list = projects
    .filter((p) => filter === 'all' || (filter === 'done') === isDone(p.approvalStatus))
    .filter((p) => !needle || [p.name, p.code, p.hospital, p.country].some((s) => s.toLowerCase().includes(needle)))

  const pick = (id: string, name: string) => {
    if (id !== project?.id) { selectProject(id); toast(`Switched to ${name}`) }
    setOpen(false); setQ('')
  }

  return (
    <section className={`table-card switcher${open ? ' open' : ''}`} aria-labelledby="switcher-title">
      <div className="switcher-bar">
        <span className="kpi-icon tint-accent"><FolderOpen /></span>
        <div className="switcher-meta">
          <span id="switcher-title" className="switcher-label">Working on</span>
          <span className="switcher-current">
            {project ? <><b>{project.name}</b><span className="cell-sub">{[project.code, project.hospital].filter(Boolean).join(' · ')}</span></> : <span className="cell-sub">No project selected</span>}
          </span>
        </div>
        <span className="switcher-stats cell-sub">{projects.length} projects · {done} done · {projects.length - done} pending</span>
        <button className="btn" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="switcher-panel">
          {open ? <><X /> Close</> : <><ArrowLeftRight /> Switch project</>}
        </button>
      </div>

      {open && (
        <div id="switcher-panel" className="switcher-panel">
          <div className="switcher-tools">
            <label className="table-search switcher-search">
              <Search />
              <input className="input" autoFocus placeholder="Search name, code, hospital…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search projects" />
            </label>
            <div className="segmented" role="tablist" aria-label="Status">
              {(['all', 'pending', 'done'] as const).map((f) => (
                <button key={f} role="tab" aria-selected={filter === f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
                  {f === 'all' ? `All ${projects.length}` : f === 'done' ? `Done ${done}` : `Pending ${projects.length - done}`}
                </button>
              ))}
            </div>
            <button className="btn btn-ghost icon-only" onClick={() => void reloadProjects()} disabled={projectsLoading} title="Reload the project list" aria-label="Reload the project list">
              <RefreshCw className={projectsLoading ? 'spin' : undefined} />
            </button>
          </div>
          {list.length === 0 ? (
            <div className="dropdown-empty">No project matches.</div>
          ) : (
            <ul className="switcher-list" role="listbox" aria-label="Projects">
              {list.map((p) => {
                const on = p.id === project?.id
                return (
                  <li key={p.id}>
                    <button type="button" role="option" aria-selected={on} className={`switcher-row${on ? ' on' : ''}`} onClick={() => pick(p.id, p.name)}>
                      <span className="switcher-avatar" aria-hidden="true">{p.name.trim().slice(0, 2).toUpperCase()}</span>
                      <span className="switcher-name">
                        <b>{p.name}</b>
                        <span className="cell-sub">{[p.code, p.hospital, p.country].filter(Boolean).join(' · ') || 'No details yet'}</span>
                      </span>
                      <StatusPill tone={approvalTone(p.approvalStatus)}>{approvalLabel(p.approvalStatus)}</StatusPill>
                      {on ? <span className="project-current"><Check /> Current</span> : <ArrowRight className="project-go" />}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}

/** Saved-setup progress: one chip per item and a bar, so what is still missing is obvious. */
function SetupChecklist({ steps }: { steps: { label: string; done: boolean }[] }) {
  const done = steps.filter((s) => s.done).length
  return (
    <div className="setup-check">
      <div className="setup-meter" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done} aria-label="Project setup completeness">
        <span style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <span className="setup-count">{done} of {steps.length} complete</span>
      <ul className="setup-chips">
        {steps.map((s) => (
          <li key={s.label} className={s.done ? 'done' : ''}>{s.done ? <CircleCheck /> : <CircleDashed />}{s.label}</li>
        ))}
      </ul>
    </div>
  )
}

const FILE_KIND: Record<string, { icon: ReactNode; tone: string; label: string }> = {
  pdf: { icon: <FileText />, tone: 'bad', label: 'PDF' },
  image: { icon: <FileImage />, tone: 'info', label: 'Image' },
  sheet: { icon: <FileSpreadsheet />, tone: 'ok', label: 'Spreadsheet' },
  cad: { icon: <PenTool />, tone: 'warn', label: 'Drawing' },
  other: { icon: <FileIcon />, tone: 'accent', label: 'File' },
}
const fileKind = (name: string) => {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  return ext === 'pdf' ? 'pdf' : ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'].includes(ext) ? 'image'
    : ['xlsx', 'xls', 'csv'].includes(ext) ? 'sheet' : ['dwg', 'dxf', 'rvt', 'ifc'].includes(ext) ? 'cad' : 'other'
}

/* ---------- FR-03 AC-02: source files ---------- */

function SourceFiles({ project, toast }: { project: Project; toast: (t: string) => void }) {
  const { tree, treeLoading, setTree } = useProjects()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [opening, setOpening] = useState<string>()
  /** The file shown in the viewer; file is set once the download finishes. */
  const [viewing, setViewing] = useState<{ id: string; name: string; file?: StoredFile; error?: string }>()
  const [err, setErr] = useState<string>()

  const closeViewer = () => setViewing(undefined)
  // Have pdf.js ready before a PDF is opened.
  const hasPdf = tree.sourceFiles.some((s) => previewKind(s.name) === 'pdf')
  useEffect(() => { if (hasPdf) void preloadPdfJs().catch(() => undefined) }, [hasPdf])

  /** PDFs and images open in the in-app viewer (shown at once while downloading); other files download. */
  const open = async (s: SourceFile) => {
    setErr(undefined)
    const viewable = !!previewKind(s.name)
    if (viewable) setViewing({ id: s.id, name: s.name })
    else setOpening(s.id)
    try {
      const f = await fetchStoredFile('tnd_sourcefiles', s.id, 'tnd_file', s.name)
      if (viewable) setViewing((v) => (v?.id === s.id ? { ...v, file: f } : v))
      else saveStoredFile(f)
    } catch (ex) {
      const msg = (ex as Error).message
      if (viewable) setViewing((v) => (v?.id === s.id ? { ...v, error: msg } : v))
      else setErr(msg)
    } finally {
      setOpening(undefined)
    }
  }

  const upload = async (file?: File) => {
    if (!file) return
    setErr(undefined)
    if (file.size > MAX_SOURCE_FILE_BYTES) { setErr('File exceeds the 10 MB limit'); return }
    setBusy(true)
    try {
      const sf = await addSourceFile(project.id, file, project.designRevision)
      setTree((t) => ({ ...t, sourceFiles: [sf, ...t.sourceFiles] }))
      toast(`${file.name} uploaded`)
    } catch (ex) {
      setErr((ex as Error).message)
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  return (
    <section className="table-card">
      <div className="card-head">
        <span className="kpi-icon tint-accent"><FileStack /></span>
        <div style={{ minWidth: 0 }}>
          <h2 className="section-title" style={{ margin: 0 }}>Source Files</h2>
          <div className="page-sub">
            Design and room-schedule files, recorded against the Design Revision {project.designRevision ? <b>{project.designRevision}</b> : '(none saved yet)'}. Max 10 MB.
          </div>
        </div>
        <input ref={input} type="file" hidden onChange={(e) => void upload(e.target.files?.[0])} />
        <button className="btn" onClick={() => input.current?.click()} disabled={busy} style={{ marginLeft: 'auto' }}>
          <Upload /> {busy ? 'Uploading…' : 'Upload File'}
        </button>
      </div>
      {err && <div className="form-error card-msg" role="alert">{err}</div>}
      {tree.sourceFiles.length === 0 ? (
        <EmptyState icon={<FilePlus />} title={treeLoading ? 'Loading files…' : 'No source files'}>
          {!treeLoading && 'Upload the approved design or room schedule this BOQ is based on.'}
        </EmptyState>
      ) : (
        <ul className="file-grid">
          {tree.sourceFiles.map((s) => {
            const k = FILE_KIND[fileKind(s.name)]
            const current = !!project.designRevision && s.designRevision === project.designRevision
            return (
              <li key={s.id}>
                <button type="button" className="file-card" onClick={() => void open(s)} disabled={opening === s.id}
                  title={previewKind(s.name) ? 'Open in viewer' : 'Download'} aria-label={`Open ${s.name}`}>
                  <span className={`file-icon tint-${k.tone}`}>{k.icon}</span>
                  <span className="file-meta">
                    <span className="file-name" title={s.name}>{opening === s.id ? 'Opening…' : s.name}</span>
                    <span className="cell-sub">{k.label} · Rev {s.designRevision || '—'} · {s.uploadDate ?? '—'}</span>
                  </span>
                  {current && <StatusPill tone="ok">Current</StatusPill>}
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {viewing && (
        <FileViewer name={viewing.name} file={viewing.file} error={viewing.error}
          onDownload={() => viewing.file && saveStoredFile(viewing.file)} onClose={closeViewer} />
      )}
    </section>
  )
}
