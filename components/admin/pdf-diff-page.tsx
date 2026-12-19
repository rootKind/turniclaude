'use client'
import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, FileDiff } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { SalaDiffChange, SalaDiffResult } from '@/lib/sala-diff'
import type { SalaSnapshotMeta } from '@/lib/queries/sala-snapshots'

/**
 * «DIFFERENZE TRA PDF» (solo admin). Variante di /turnisala che mostra SOLO le
 * celle cambiarie fra due PDF dello stesso mese — e le persone che le hanno
 * subite. Due modi: due caricamenti già fatti (le coppie consecutive di ogni
 * mese, dalla più recente) oppure due file caricati adesso, senza salvarli.
 */

interface DiffResponse {
  diff: SalaDiffResult
  from: { label: string; uploaded_at?: string }
  to: { label: string; uploaded_at?: string }
}

interface Coppia {
  key: string
  month: string
  from: SalaSnapshotMeta
  to: SalaSnapshotMeta
}

const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic']

function formatLabel(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return `${MESI[m - 1] ?? m} ${y}`
}

function formatQuando(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  return d.toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

export function PdfDiffPage() {
  const router = useRouter()
  const [snapshots, setSnapshots] = useState<SalaSnapshotMeta[] | null>(null)
  const [listError, setListError] = useState<string | null>(null)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [result, setResult] = useState<DiffResponse | null>(null)
  const [resultMonth, setResultMonth] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [fileA, setFileA] = useState<File | null>(null)
  const [fileB, setFileB] = useState<File | null>(null)
  const [uploadMonth, setUploadMonth] = useState('')
  const [uploadError, setUploadError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    fetch('/api/admin/sala-diff')
      .then(async r => {
        const body = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(body?.error ?? 'Errore nel caricamento')
        return body as { snapshots: SalaSnapshotMeta[] }
      })
      .then(body => { if (alive) setSnapshots(body.snapshots) })
      .catch(err => { if (alive) setListError((err as Error).message) })
    return () => { alive = false }
  }, [])

  // Coppie CONSECUTIVE per mese (per data di caricamento), dalla più recente.
  const coppie = useMemo<Coppia[]>(() => {
    const perMese = new Map<string, SalaSnapshotMeta[]>()
    for (const s of snapshots ?? []) {
      const l = perMese.get(s.month) ?? []
      l.push(s)
      perMese.set(s.month, l)
    }
    const out: Coppia[] = []
    for (const [month, list] of [...perMese.entries()].sort((a, b) => b[0].localeCompare(a[0]))) {
      const ordinate = [...list].sort((a, b) => a.uploaded_at.localeCompare(b.uploaded_at))
      for (let i = 1; i < ordinate.length; i++) {
        out.push({ key: `${ordinate[i - 1].id}|${ordinate[i].id}`, month, from: ordinate[i - 1], to: ordinate[i] })
      }
    }
    return out
  }, [snapshots])

  useEffect(() => {
    if (selectedKey || coppie.length === 0) return
    setSelectedKey(coppie[0].key)
    void confrontaCoppia(coppie[0])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coppie])

  async function confrontaCoppia(coppia: Coppia) {
    setLoading(true)
    setError(null)
    try {
      const r = await fetch('/api/admin/sala-diff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fromId: coppia.from.id, toId: coppia.to.id }),
      })
      const body = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(body?.error ?? 'Confronto non riuscito')
      setResult(body as DiffResponse)
      setResultMonth(coppia.month)
    } catch (err) {
      setError((err as Error).message)
      setResult(null)
    } finally {
      setLoading(false)
    }
  }

  async function rilevaMese(file: File) {
    const fd = new FormData()
    fd.append('files', file)
    try {
      const r = await fetch('/api/admin/detect-pdf-month', { method: 'POST', body: fd })
      if (!r.ok) return null
      const body = (await r.json()) as { results?: Array<{ month?: string | null }> }
      return body.results?.[0]?.month ?? null
    } catch {
      return null
    }
  }

  async function scegliFile(quale: 'A' | 'B', file: File | null) {
    setUploadError(null)
    if (quale === 'A') setFileA(file)
    else setFileB(file)
    if (file) {
      const mese = await rilevaMese(file)
      if (mese && !uploadMonth) setUploadMonth(mese)
    }
  }

  async function confrontaFile() {
    if (!fileA || !fileB) return
    if (!/^\d{4}-\d{2}$/.test(uploadMonth)) {
      setUploadError('Scegli il mese (YYYY-MM)')
      return
    }
    setLoading(true)
    setUploadError(null)
    setError(null)
    try {
      const fd = new FormData()
      fd.append('month', uploadMonth)
      fd.append('pdfA', fileA)
      fd.append('pdfB', fileB)
      const r = await fetch('/api/admin/sala-diff', { method: 'POST', body: fd })
      const body = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(body?.error ?? 'Confronto non riuscito')
      setResult(body as DiffResponse)
      setResultMonth(uploadMonth)
      setSelectedKey(null)
    } catch (err) {
      setUploadError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  const perGiorno = useMemo(() => {
    const m = new Map<number, SalaDiffChange[]>()
    for (const c of result?.diff.changes ?? []) {
      const l = m.get(c.day) ?? []
      l.push(c)
      m.set(c.day, l)
    }
    return [...m.entries()].sort((a, b) => a[0] - b[0])
  }, [result])

  return (
    <div className="max-w-lg mx-auto px-4 pt-6 pb-4 space-y-4">
      <div className="flex items-center gap-3">
        <button
          onClick={() => router.push('/admin')}
          aria-label="Torna al pannello admin"
          className="text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft size={20} />
        </button>
        <h1 className="text-lg font-bold flex-1">Differenze tra PDF</h1>
        <FileDiff size={18} className="text-muted-foreground" />
      </div>

      {/* Coppie consecutive già caricate */}
      <section className="rounded-xl border bg-card px-3 py-3 space-y-2">
        <p className="text-sm font-semibold">Caricamenti consecutivi</p>
        {listError && <p className="text-xs text-destructive">{listError}</p>}
        {!snapshots && !listError && <p className="text-xs text-muted-foreground">Caricamento…</p>}
        {snapshots && coppie.length === 0 && (
          <p className="text-xs text-muted-foreground">
            Servono due caricamenti dello stesso mese. Finora ce ne sono {snapshots.length}.
          </p>
        )}
        {coppie.length > 0 && (
          <div className="flex flex-col gap-1.5">
            {coppie.map(c => (
              <button
                key={c.key}
                type="button"
                onClick={() => { setSelectedKey(c.key); void confrontaCoppia(c) }}
                aria-pressed={selectedKey === c.key}
                className={cn(
                  'flex min-h-11 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                  selectedKey === c.key
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border text-muted-foreground hover:text-foreground',
                )}
              >
                <span className="font-semibold">{formatLabel(c.month)}</span>
                <span className="tabular-nums">
                  {formatQuando(c.from.uploaded_at)} → {formatQuando(c.to.uploaded_at)}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Due PDF adesso, senza salvarli */}
      <section className="rounded-xl border bg-card px-3 py-3 space-y-2">
        <p className="text-sm font-semibold">Confronta due PDF adesso</p>
        <p className="text-[11px] leading-snug text-muted-foreground">
          I file non vengono salvati: si leggono e si confrontano.
        </p>
        <label className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-border px-3 text-xs">
          <span className="text-muted-foreground">PDF di partenza</span>
          <input
            type="file"
            accept=".pdf,application/pdf"
            aria-label="PDF di partenza"
            onChange={e => void scegliFile('A', e.target.files?.[0] ?? null)}
            className="max-w-[55%] text-[11px]"
          />
        </label>
        <label className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-border px-3 text-xs">
          <span className="text-muted-foreground">PDF di arrivo</span>
          <input
            type="file"
            accept=".pdf,application/pdf"
            aria-label="PDF di arrivo"
            onChange={e => void scegliFile('B', e.target.files?.[0] ?? null)}
            className="max-w-[55%] text-[11px]"
          />
        </label>
        <div className="flex items-center gap-2">
          <label className="text-xs text-muted-foreground" htmlFor="diff-month">Mese</label>
          <input
            id="diff-month"
            type="month"
            value={uploadMonth}
            onChange={e => setUploadMonth(e.target.value)}
            className="rounded-lg border border-border bg-background px-2 py-1.5 text-xs outline-none focus:border-primary"
          />
          <button
            type="button"
            onClick={() => void confrontaFile()}
            disabled={!fileA || !fileB || loading}
            className={cn(
              'ml-auto min-h-11 rounded-lg px-4 text-xs font-semibold transition-opacity',
              fileA && fileB && !loading
                ? 'bg-primary text-primary-foreground'
                : 'cursor-not-allowed bg-muted text-muted-foreground',
            )}
          >
            {loading ? 'Confronto…' : 'Confronta'}
          </button>
        </div>
        {uploadError && <p className="text-[11px] font-medium text-destructive">{uploadError}</p>}
      </section>

      {error && <p className="text-xs text-destructive">{error}</p>}
      {loading && !result && <p className="text-xs text-muted-foreground">Calcolo delle differenze…</p>}

      {result && (
        <section className="rounded-xl border bg-card px-3 py-3 space-y-3" aria-live="polite">
          <div>
            <p className="text-sm font-semibold">
              {result.from.label} → {result.to.label}
            </p>
            <p className="text-[11px] text-muted-foreground tabular-nums">
              {result.diff.changes.length === 0
                ? 'Nessuna differenza'
                : `${result.diff.changes.length} cambi in ${result.diff.persons.length} person${result.diff.persons.length === 1 ? 'a' : 'e'}`}
              {resultMonth ? ` · ${formatLabel(resultMonth)}` : ''}
            </p>
          </div>

          {result.diff.persons.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {result.diff.persons.map(p => (
                <span
                  key={p.name}
                  data-persona-cambiata={p.name}
                  className="rounded-full border border-border px-2 py-0.5 text-[11px]"
                >
                  {p.name}
                  <span className="tabular-nums text-muted-foreground"> · {p.changes}</span>
                </span>
              ))}
            </div>
          )}

          {result.diff.onlyFrom.length > 0 && (
            <p className="text-[11px] text-muted-foreground">
              Solo nel PDF di partenza: {result.diff.onlyFrom.join(', ')}
            </p>
          )}
          {result.diff.onlyTo.length > 0 && (
            <p className="text-[11px] text-muted-foreground">
              Solo nel PDF di arrivo: {result.diff.onlyTo.join(', ')}
            </p>
          )}

          {perGiorno.map(([day, cambi]) => (
            <div key={day} data-diff-giorno={day} className="border-t border-border/60 pt-2">
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {resultMonth
                  ? `${String(day).padStart(2, '0')}/${resultMonth.split('-')[1]}`
                  : `Giorno ${day}`}
              </p>
              <div className="flex flex-col gap-1">
                {cambi.map((c, i) => (
                  <div key={`${c.name}-${i}`} className="flex items-center gap-2 text-xs">
                    <span className="flex-1 truncate font-medium">{c.name}</span>
                    <span className="tabular-nums text-muted-foreground">{c.from || '—'}</span>
                    <span className="text-muted-foreground" aria-hidden="true">→</span>
                    <span className="tabular-nums font-semibold text-destructive">{c.to || '—'}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </section>
      )}
    </div>
  )
}
