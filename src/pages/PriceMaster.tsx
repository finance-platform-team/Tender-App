// Price Master: FR-08 (#84138) Update Reference Equipment Price, FR-09 (#84139) Bulk Import Approved Price List.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Check, Download, FileUp, Paperclip, Plus, Search, Star, Tag, Upload } from 'lucide-react'
import { listDepartmentMasters } from '../data/repo'
import { listAllReferences } from '../data/reference'
import type { Reference } from '../data/workspace'
import {
  Currency, OFFER_STATUS, OfferStatus, PRICE_STATUS, PriceSourceType, PriceStatus, SOURCE, label,
} from '../data/choices'
import {
  MAX_ATTACHMENT_BYTES, approvePrice, createPrice, isOfferSource, landedCost, latestApproved, listOffers, listPrices, money, statusFor,
  type OfferRef, type PriceRecord,
} from '../data/prices'
import { TEMPLATE_CSV, importValidRows, parseCsv, validateRows, type ImportRow } from '../data/priceImport'
import { Drawer, EmptyState, StatusPill } from '../components/ui'
import { ChoiceSelect, Field } from '../components/form'
import { useToast } from '../components/hooks'

const errText = (e: unknown) => (e as Error).message
const today = () => new Date().toISOString().slice(0, 10)
type StatusFilter = 'all' | 'approved' | 'pending'

export function PriceMaster() {
  const [refs, setRefs] = useState<Reference[]>()
  const [depts, setDepts] = useState<Map<string, string>>(new Map())
  const [prices, setPrices] = useState<PriceRecord[]>()
  const [offers, setOffers] = useState<OfferRef[]>([])
  const [loadErr, setLoadErr] = useState<string>()
  const [q, setQ] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [panel, setPanel] = useState<'add' | 'import'>()
  const [panelKey, setPanelKey] = useState(0)
  const [approving, setApproving] = useState<string>()
  const { toast, node: toastNode } = useToast()

  useEffect(() => {
    let alive = true
    Promise.all([listAllReferences(), listDepartmentMasters(), listPrices(), listOffers()])
      .then(([r, d, p, o]) => { if (alive) { setRefs(r); setDepts(new Map(d.map((x) => [x.id, x.name]))); setPrices(p); setOffers(o) } })
      .catch((e) => { if (alive) setLoadErr(errText(e)) })
    return () => { alive = false }
  }, [])

  const refById = useMemo(() => new Map((refs ?? []).map((r) => [r.id, r])), [refs])
  const inUse = useMemo(() => {
    const ids = new Set<string>()
    for (const r of refs ?? []) { const p = latestApproved(prices ?? [], r.id); if (p) ids.add(p.id) }
    return ids
  }, [refs, prices])

  const needle = q.trim().toLowerCase()
  const rows = (prices ?? [])
    .filter((p) => statusFilter === 'all' || (statusFilter === 'approved' ? p.status === PRICE_STATUS.Approved : p.status === PRICE_STATUS.Pending))
    .filter((p) => {
      if (!needle) return true
      const r = refById.get(p.refId)
      return [r?.name ?? '', r?.refCode ?? '', depts.get(r?.departmentId ?? '') ?? '', p.supplier, p.sourceReference, p.brand, p.model]
        .some((s) => s.toLowerCase().includes(needle))
    })
    .sort((a, b) => b.priceDate.localeCompare(a.priceDate))
  const pendingCount = (prices ?? []).filter((p) => p.status === PRICE_STATUS.Pending).length
  const open = (p: 'add' | 'import') => { setPanel(p); setPanelKey((k) => k + 1) }

  const onApprove = async (p: PriceRecord) => {
    setApproving(p.id)
    try {
      const approvedOn = await approvePrice(p.id)
      setPrices((list) => (list ?? []).map((x) => (x.id === p.id ? { ...x, status: PRICE_STATUS.Approved, approvedOn } : x)))
      toast('Price approved')
    } catch (e) { toast(errText(e)) } finally { setApproving(undefined) }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Price Master</h1>
          <p className="page-sub">Priced evidence for each governed reference equipment. Budget uses the latest approved Landed Unit Cost.</p>
        </div>
        <div className="page-actions">
          <button className="btn" onClick={() => open('import')} disabled={!refs}><FileUp /> Bulk Import</button>
          <button className="btn btn-primary" onClick={() => open('add')} disabled={!refs}><Plus /> Add Price Record</button>
        </div>
      </div>

      {loadErr && <div className="form-error" role="alert">{loadErr}</div>}

      <section className="table-card">
        <div className="card-head">
          <div className="segmented" role="tablist">
            {(['all', 'approved', 'pending'] as const).map((s) => (
              <button key={s} className={`${statusFilter === s ? ' on' : ''}`} onClick={() => setStatusFilter(s)}>
                {s === 'all' ? `All (${prices?.length ?? 0})` : s === 'approved' ? 'Approved' : `Pending Approval (${pendingCount})`}
              </button>
            ))}
          </div>
          <label className="table-search">
            <Search />
            <input className="input" placeholder="Search equipment, supplier, reference…" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
        </div>
        {!prices && !loadErr && <div className="dropdown-empty">Loading…</div>}
        {prices && rows.length === 0 && (
          <EmptyState icon={<Tag />} title={prices.length ? 'No matching price records' : 'No price records yet'}
            action={!prices.length ? <button className="btn" onClick={() => open('add')}><Plus /> Add Price Record</button> : undefined}>
            {!prices.length && (refs?.length
              ? 'Record a price from a Purchase Order, a market benchmark or an offer, or bulk-import an approved price list.'
              : 'Add equipment to Department Equipment Reference first, then record its prices here.')}
          </EmptyState>
        )}
        {rows.length > 0 && (
          <div className="table-scroll">
            <table className="data static">
              <thead>
                <tr>
                  <th>Equipment</th><th>Source</th><th>Supplier</th><th className="r">Unit Price</th><th className="r">Landed Unit Cost</th>
                  <th>Price Date</th><th>Status</th><th />
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const r = refById.get(p.refId)
                  return (
                    <tr key={p.id}>
                      <td>
                        <div className="cell-name">{r?.name ?? '—'}</div>
                        <div className="cell-sub"><span className="mono">{r?.refCode}</span> · {depts.get(r?.departmentId ?? '') ?? '—'}</div>
                      </td>
                      <td>
                        <div>{label(PriceSourceType, p.sourceType)}</div>
                        <div className="cell-sub">{p.sourceReference || '—'}{p.attachmentName && <> · <Paperclip size={11} /> {p.attachmentName}</>}</div>
                      </td>
                      <td>
                        <div>{p.supplier || '—'}</div>
                        {(p.brand || p.model) && <div className="cell-sub">{[p.brand, p.model].filter(Boolean).join(' · ')}</div>}
                      </td>
                      <td className="r nowrap">{money(p.unitPrice, p.currency)}</td>
                      <td className="r nowrap"><b>{money(p.landed, p.currency)}</b></td>
                      <td className="nowrap">{p.priceDate || '—'}</td>
                      <td>
                        <StatusPill tone={p.status === PRICE_STATUS.Approved ? 'ok' : 'warn'}>{label(PriceStatus, p.status)}</StatusPill>
                        {inUse.has(p.id) && <div className="cell-sub in-use"><Star size={11} /> Used by Budget</div>}
                      </td>
                      <td className="r">
                        {p.status === PRICE_STATUS.Pending && (
                          <button className="btn btn-ghost" onClick={() => void onApprove(p)} disabled={approving === p.id}><Check /> {approving === p.id ? 'Approving…' : 'Approve'}</button>
                        )}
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
        key={`p${panelKey}`} open={panel === 'add'} refs={refs ?? []} deptName={(id) => depts.get(id) ?? ''} offers={offers}
        onClose={() => setPanel(undefined)}
        onSaved={(p) => { setPrices((l) => [p, ...(l ?? [])]); setPanel(undefined); toast('Price record saved') }}
      />
      <ImportDrawer
        key={`i${panelKey}`} open={panel === 'import'} refs={refs ?? []} deptName={(id) => depts.get(id) ?? ''} existing={prices ?? []}
        onClose={() => setPanel(undefined)}
        onImported={(list) => setPrices((l) => [...list, ...(l ?? [])])}
      />
      {toastNode}
    </div>
  )
}

/* ---------- FR-08: add price record ---------- */

function PriceDrawer({ open, refs, deptName, offers, onClose, onSaved }: {
  open: boolean; refs: Reference[]; deptName: (id: string) => string; offers: OfferRef[]
  onClose: () => void; onSaved: (p: PriceRecord) => void
}) {
  const [f, setF] = useState({
    ref: '', source: String(SOURCE.PurchaseOrder), offer: '', currency: String(932100000), price: '', date: today(),
    sourceRef: '', supplier: '', brand: '', model: '', shipping: '', customs: '', installation: '', vat: '', fx: '',
  })
  const [file, setFile] = useState<File>()
  const [err, setErr] = useState<string>()
  const [busy, setBusy] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const set = (k: keyof typeof f, v: string) => { setF((x) => ({ ...x, [k]: v })); setErr(undefined) }
  const close = () => { if (!busy) onClose() }

  const sortedRefs = useMemo(() => [...refs].sort((a, b) => deptName(a.departmentId).localeCompare(deptName(b.departmentId)) || a.name.localeCompare(b.name)), [refs, deptName])
  const sourceType = Number(f.source)
  const offerSource = isOfferSource(sourceType)
  const refOffers = offers.filter((o) => !o.refId || o.refId === f.ref)
  const offer = offers.find((o) => o.id === f.offer)
  const n = (v: string) => (v.trim() === '' ? 0 : Number(v))
  const landed = landedCost({ unitPrice: n(f.price), shipping: n(f.shipping), customs: n(f.customs), installation: n(f.installation), vat: n(f.vat) })
  const willBe = statusFor(sourceType, offerSource ? offer : undefined)

  const pickRef = (id: string) => {
    const r = refs.find((x) => x.id === id)
    setF((x) => ({ ...x, ref: id, offer: '', brand: x.brand || r?.brand || '', model: x.model || r?.model || '' }))
    setErr(undefined)
  }
  const pickFile = (fl?: File) => {
    setErr(undefined)
    if (fl && fl.size > MAX_ATTACHMENT_BYTES) { setErr('Attachment exceeds the 10 MB limit'); setFile(undefined); if (fileInput.current) fileInput.current.value = ''; return } // AC-06
    setFile(fl)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const ref = refs.find((r) => r.id === f.ref)
    if (!ref) { setErr('Select the reference equipment'); return }
    if (offerSource && !offer) { setErr('Select the related offer for this source type'); return } // AC-03
    const price = Number(f.price)
    if (f.price.trim() === '' || !(price > 0)) { setErr('Enter a Unit Price greater than 0'); return }
    if (!f.date) { setErr('Enter the Price Date'); return }
    if ([f.shipping, f.customs, f.installation, f.vat].some((v) => !(n(v) >= 0))) { setErr('Cost components must be 0 or more'); return }
    if (file && file.size > MAX_ATTACHMENT_BYTES) { setErr('Attachment exceeds the 10 MB limit'); return }
    if (f.fx.trim() !== '' && !(Number(f.fx) > 0)) { setErr('FX Rate must be greater than 0'); return }
    setBusy(true)
    try {
      const saved = await createPrice({
        refId: ref.id, refCode: ref.refCode, sourceType, relatedOfferId: offerSource ? offer?.id : undefined, currency: Number(f.currency),
        unitPrice: price, priceDate: f.date, sourceReference: f.sourceRef, supplier: f.supplier || offer?.supplier || '', brand: f.brand, model: f.model,
        shipping: n(f.shipping), customs: n(f.customs), installation: n(f.installation), vat: n(f.vat), status: willBe,
        fxRate: f.fx.trim() ? Number(f.fx) : undefined,
      }, file)
      onSaved(saved)
    } catch (ex) { setErr(errText(ex)) } finally { setBusy(false) }
  }

  return (
    <Drawer open={open} title="Add Price Record" icon={<Tag />} onClose={close} footer={<>
      <button className="btn" type="button" onClick={close} disabled={busy}>Cancel</button>
      <button className="btn btn-primary" type="submit" form="price-form" disabled={busy}>{busy ? 'Saving…' : 'Save Price Record'}</button>
    </>}>
      <form id="price-form" className="form-grid" onSubmit={submit} noValidate>
        <Field label="Reference Equipment" required>
          <select className="input" value={f.ref} onChange={(e) => pickRef(e.target.value)}>
            <option value="">{refs.length ? 'Select equipment…' : 'No reference equipment yet'}</option>
            {sortedRefs.map((r) => <option key={r.id} value={r.id}>{r.name} — {deptName(r.departmentId)} ({r.refCode})</option>)}
          </select>
        </Field>
        <Field label="Source Type" required>
          <ChoiceSelect value={f.source} onChange={(v) => { set('source', v); set('offer', '') }} map={PriceSourceType} />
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
        <div className="form-row three">
          <Field label="Currency" required>
            <select className="input" value={f.currency} onChange={(e) => set('currency', e.target.value)}>
              {Object.entries(Currency).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
          <Field label="Unit Price" required><input className="input" type="number" min={0} step="any" value={f.price} onChange={(e) => set('price', e.target.value)} /></Field>
          <Field label="Price Date" required><input className="input" type="date" value={f.date} onChange={(e) => set('date', e.target.value)} /></Field>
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
        {f.currency !== '932100000' && (
          <Field label="FX Rate to Budget Currency" hint={`1 ${Currency[Number(f.currency)]} = ? in the project's budget currency (EGP). Recorded at approval; Budget uses it when currencies differ.`}>
            <input className="input" type="number" min={0} step="any" value={f.fx} onChange={(e) => set('fx', e.target.value)} placeholder="e.g. 48.5" />
          </Field>
        )}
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
