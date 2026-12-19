'use client'
import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, FileDiff } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  resultFromChanges,
  type SalaDiffChange,
  type SalaDiffPair,
  type SalaDiffResult,
} from '@/lib/sala-diff'

/**
 * «DIFFERENZE TRA PDF» (solo admin). Variante di /turnisala che mostra SOLO le
 * celle cambiate fra due PDF dello stesso mese — e le persone che le hanno
 * subite. Due modi: i confronti già salvati (upload da /turnisala oppure
 * manuali) e due file caricati adesso scegliendo il giorno di riferimento.
 *
 * Nella vista si può filtrare cliccando una PERSONA, una DATA, o entrambe:
 * multi-selezione, i due filtri si combinano.
 */

interface Vista {
  diff: SalaDiffResult
  month: string
  from: { label: string; date: string | null; uploaded_at?: string }
  to: { label: string; date: string | null; uploaded_at?: string }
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

/** Giorno breve „19/12” da YYYY-MM-DD; se manca, ricade sull'istante di upload. */
function formatGiorno(date: string | null, fallbackIso?: string): string {
  if (date) return `${date.slice(8, 10)}/${date.slice(5, 7)}`
  return formatQuando(fallbackIso)
}

function oggiLocale(): string {
  return new Date().toLocaleDateString('en-CA')
}

function giornoPrima(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(y, m - 1, d - 1)
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}

function vistaDaCoppia(c: SalaDiffPair): Vista {
  return {
    diff: resultFromChanges(c.changes),
    month: c.month,
    from: { label: c.from.label, date: c.from.date, uploaded_at: c.from.date ? undefined : c.uploaded_at },
    to: { label: c.to.label, date: c.to.date, uploaded_at: c.uploaded_at },
  }
}

export function PdfDiffPage() {
  const router = useRouter()
  const [coppie, setCoppie] = useState<SalaDiffPair[] | null>(null)
  const [listError, setListError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [vista, setVista] = useState<Vista | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Filtri della vista: nomi di persona e giorni (1..31), indipendenti fra loro.
  const [selPersone, setSelPersone] = useState<string[]>([])
  const [selGiorni, setSelGiorni] = useState<number[]>([])

  const [fileA, setFileA] = useState<File | null>(null)
  const [fileB, setFileB] = useState<File | null>(null)
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [salva, setSalva] = useState(true)
  const [uploadError, setUploadError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    fetch('/api/admin/sala-diff')
      .then(async r => {
        const body = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(body?.error ?? 'Errore nel caricamento')
        return body as { pairs: SalaDiffPair[] }
      })
      .then(body => {
        if (!alive) return
        setCoppie(body.pairs)
        const prima = body.pairs[0]
        if (prima) {
          setSelectedId(prima.id)
          setVista(vistaDaCoppia(prima))
        }
      })
      .catch(err => { if (alive) setListError((err as Error).message) })
    return () => { alive = false }
  }, [])

  function azzeraFiltri() {
    setSelPersone([])
    setSelGiorni([])
  }

  function mostraCoppia(c: SalaDiffPair) {
    setSelectedId(c.id)
    setVista(vistaDaCoppia(c))
    azzeraFiltri()
    setError(null)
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
    if (!file) return
    const mese = await rilevaMese(file)
    // PDF di oggi: precompila i due giorni (oggi e ieri), l'admin li corregge.
    if (quale === 'B' && mese && mese === oggiLocale().slice(0, 7)) {
      setToDate(prev => {
        if (prev) return prev
        const oggi = oggiLocale()
        setFromDate(f => f || giornoPrima(oggi))
        return oggi
      })
    }
  }

  async function confrontaFile() {
    if (!fileA || !fileB) return
    if (!fromDate || !toDate) {
      setUploadError('Scegli il giorno del PDF di partenza e quello di arrivo')
      return
    }
    if (fromDate.slice(0, 7) !== toDate.slice(0, 7)) {
      setUploadError('I due PDF devono essere dello stesso mese')
      return
    }
    if (fromDate > toDate) {
      setUploadError('Il giorno di arrivo deve venire dopo quello di partenza')
      return
    }
    setLoading(true)
    setUploadError(null)
    setError(null)
    try {
      const fd = new FormData()
      fd.append('fromDate', fromDate)
      fd.append('toDate', toDate)
      fd.append('save', salva ? '1' : '0')
      fd.append('pdfA', fileA)
      fd.append('pdfB', fileB)
      const r = await fetch('/api/admin/sala-diff', { method: 'POST', body: fd })
      const body = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(body?.error ?? 'Confronto non riuscito')
      const risposta = body as {
        diff: SalaDiffResult
        month: string
        from: { label: string; date: string }
        to: { label: string; date: string }
        pair: SalaDiffPair | null
      }
      setVista({ diff: risposta.diff, month: risposta.month, from: risposta.from, to: risposta.to })
      azzeraFiltri()
      if (risposta.pair) {
        setCoppie(prev => [risposta.pair as SalaDiffPair, ...(prev ?? []).filter(p => p.id !== risposta.pair?.id)])
        setSelectedId(risposta.pair.id)
      } else {
        setSelectedId(null)
      }
    } catch (err) {
      setUploadError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  function togglePersona(nome: string) {
    setSelPersone(prev => (prev.includes(nome) ? prev.filter(n => n !== nome) : [...prev, nome]))
  }

  function toggleGiorno(day: number) {
    setSelGiorni(prev => (prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day]))
  }

  const tuttiCambi = useMemo(() => vista?.diff.changes ?? [], [vista])

  /** Cambi del giorno filtrati per persona: base dei conteggi per persona. */
  const cambiPerGiorno = useMemo(
    () => (selGiorni.length === 0 ? tuttiCambi : tuttiCambi.filter(c => selGiorni.includes(c.day))),
    [tuttiCambi, selGiorni],
  )

  const cambiFiltrati = useMemo(
    () => (selPersone.length === 0 ? cambiPerGiorno : cambiPerGiorno.filter(c => selPersone.includes(c.name))),
    [cambiPerGiorno, selPersone],
  )

  const conteggioPerPersona = useMemo(() => {
    const m = new Map<string, number>()
    for (const c of cambiPerGiorno) m.set(c.name, (m.get(c.name) ?? 0) + 1)
    return m
  }, [cambiPerGiorno])

  /** Tutti i giorni con cambi nel confronto; ognuno sa quanti ne mostrerebbe. */
  const perGiorno = useMemo(() => {
    const m = new Map<number, SalaDiffChange[]>()
    for (const c of tuttiCambi) {
      const l = m.get(c.day) ?? []
      l.push(c)
      m.set(c.day, l)
    }
    return [...m.entries()].sort((a, b) => a[0] - b[0])
  }, [tuttiCambi])

  const filtriAttivi = selPersone.length > 0 || selGiorni.length > 0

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

      {/* Confronti salvati: upload automatici + manuali */}
      <section className="rounded-xl border bg-card px-3 py-3 space-y-2">
        <p className="text-sm font-semibold">Confronti salvati</p>
        {listError && <p className="text-xs text-destructive">{listError}</p>}
        {!coppie && !listError && <p className="text-xs text-muted-foreground">Caricamento…</p>}
        {coppie && coppie.length === 0 && (
          <p className="text-xs text-muted-foreground">
            Nessun confronto ancora. Carica due PDF qui sotto: il confronto resta salvato con i giorni che scegli.
          </p>
        )}
        {coppie && coppie.length > 0 && (
          <div className="flex flex-col gap-1.5">
            {coppie.map(c => (
              <button
                key={c.id}
                type="button"
                onClick={() => mostraCoppia(c)}
                aria-pressed={selectedId === c.id}
                className={cn(
                  'flex min-h-11 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors',
                  selectedId === c.id
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border text-muted-foreground hover:text-foreground',
                )}
              >
                <span className="flex min-w-0 items-center gap-1.5 font-semibold">
                  <span className="whitespace-nowrap">{formatLabel(c.month)}</span>
                  {c.source === 'manual' && (
                    <span className="rounded-full border border-border px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-muted-foreground">
                      manuale
                    </span>
                  )}
                </span>
                <span className="whitespace-nowrap tabular-nums">
                  {formatGiorno(c.from.date, c.uploaded_at)} → {formatGiorno(c.to.date, c.uploaded_at)}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Due PDF adesso, col giorno di riferimento */}
      <section className="rounded-xl border bg-card px-3 py-3 space-y-2">
        <p className="text-sm font-semibold">Confronta due PDF</p>
        <p className="text-[11px] leading-snug text-muted-foreground">
          Scegli i due file e il giorno a cui fa riferimento ciascun PDF. Con «Salva nello storico» il confronto
          resta nell&apos;elenco qui sopra, coi suoi giorni.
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
          <span className="text-muted-foreground">Giorno di partenza</span>
          <input
            type="date"
            aria-label="Giorno del PDF di partenza"
            value={fromDate}
            onChange={e => setFromDate(e.target.value)}
            className="rounded-lg border border-border bg-background px-2 py-1.5 text-xs outline-none focus:border-primary"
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
        <label className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-border px-3 text-xs">
          <span className="text-muted-foreground">Giorno di arrivo</span>
          <input
            type="date"
            aria-label="Giorno del PDF di arrivo"
            value={toDate}
            onChange={e => setToDate(e.target.value)}
            className="rounded-lg border border-border bg-background px-2 py-1.5 text-xs outline-none focus:border-primary"
          />
        </label>
        <div className="flex items-center justify-between gap-2">
          <label className="flex min-h-11 items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={salva}
              onChange={e => setSalva(e.target.checked)}
              aria-label="Salva nello storico"
              className="size-4 accent-[var(--primary)]"
            />
            <span>Salva nello storico</span>
          </label>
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
      {loading && !vista && <p className="text-xs text-muted-foreground">Calcolo delle differenze…</p>}

      {vista && (
        <section className="rounded-xl border bg-card px-3 py-3 space-y-3" aria-live="polite">
          <div className="min-w-0">
            <p className="text-sm font-semibold tabular-nums">
              {formatGiorno(vista.from.date, vista.from.uploaded_at)} → {formatGiorno(vista.to.date, vista.to.uploaded_at)}
              <span className="ml-1.5 text-xs font-normal text-muted-foreground">{formatLabel(vista.month)}</span>
            </p>
            <p className="truncate text-[11px] text-muted-foreground">
              {vista.from.label} → {vista.to.label}
            </p>
            <p className="text-[11px] text-muted-foreground tabular-nums">
              {tuttiCambi.length === 0
                ? 'Nessuna differenza'
                : `${tuttiCambi.length} cambi in ${vista.diff.persons.length} person${vista.diff.persons.length === 1 ? 'a' : 'e'}`}
            </p>
          </div>

          {tuttiCambi.length > 0 && (
            <p className="text-[11px] leading-snug text-muted-foreground">
              Tocca una persona o una data per filtrare. Puoi sceglierne più di una e combinare i due filtri.
            </p>
          )}

          {filtriAttivi && (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-muted/50 px-2.5 py-1.5 text-[11px]">
              <span className="tabular-nums text-muted-foreground">
                {cambiFiltrati.length} di {tuttiCambi.length} cambi
                {selPersone.length > 0 ? ` · ${selPersone.length} person${selPersone.length === 1 ? 'a' : 'e'}` : ''}
                {selGiorni.length > 0 ? ` · ${selGiorni.length} giorn${selGiorni.length === 1 ? 'o' : 'i'}` : ''}
              </span>
              <button type="button" onClick={azzeraFiltri} className="min-h-9 px-1 font-semibold text-primary">
                Azzera
              </button>
            </div>
          )}

          {vista.diff.persons.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {vista.diff.persons.map(p => {
                const attiva = selPersone.includes(p.name)
                const n = conteggioPerPersona.get(p.name) ?? 0
                return (
                  <button
                    key={p.name}
                    type="button"
                    data-persona-cambiata={p.name}
                    aria-pressed={attiva}
                    disabled={n === 0 && !attiva}
                    onClick={() => togglePersona(p.name)}
                    className={cn(
                      'flex min-h-8 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] transition-colors',
                      attiva
                        ? 'border-primary bg-primary/10 font-semibold text-foreground'
                        : n === 0
                          ? 'border-border/50 text-muted-foreground/50'
                          : 'border-border text-foreground hover:border-primary/50',
                    )}
                  >
                    {p.name}
                    <span className="tabular-nums text-muted-foreground">{n}</span>
                  </button>
                )
              })}
            </div>
          )}

          {vista.diff.onlyFrom.length > 0 && (
            <p className="text-[11px] text-muted-foreground">
              Solo nel PDF di partenza: {vista.diff.onlyFrom.join(', ')}
            </p>
          )}
          {vista.diff.onlyTo.length > 0 && (
            <p className="text-[11px] text-muted-foreground">
              Solo nel PDF di arrivo: {vista.diff.onlyTo.join(', ')}
            </p>
          )}

          {perGiorno.map(([day, cambiGiorno]) => {
            const visibili = selPersone.length === 0
              ? cambiGiorno
              : cambiGiorno.filter(c => selPersone.includes(c.name))
            const giornoScelto = selGiorni.includes(day)
            const espanso = selGiorni.length === 0 || giornoScelto
            return (
              <div key={day} data-diff-giorno={day} className="border-t border-border/60 pt-2">
                <button
                  type="button"
                  aria-pressed={giornoScelto}
                  onClick={() => toggleGiorno(day)}
                  className={cn(
                    'mb-1 flex min-h-8 w-full items-center justify-between gap-2 rounded-md px-1 text-left text-[11px] font-semibold uppercase tracking-wide transition-colors',
                    giornoScelto
                      ? 'bg-primary/10 text-foreground'
                      : espanso
                        ? 'text-muted-foreground hover:text-foreground'
                        : 'text-muted-foreground/50 hover:text-muted-foreground',
                  )}
                >
                  <span>
                    {vista.month
                      ? `${String(day).padStart(2, '0')}/${vista.month.split('-')[1]}`
                      : `Giorno ${day}`}
                  </span>
                  <span className="tabular-nums">{visibili.length}</span>
                </button>
                {espanso && visibili.length > 0 && (
                  <div className="flex flex-col gap-1">
                    {visibili.map((c, i) => (
                      <div key={`${c.name}-${i}`} data-diff-riga={c.name} className="flex items-center gap-2 text-xs">
                        <span className="flex-1 truncate font-medium">{c.name}</span>
                        <span className="tabular-nums text-muted-foreground">{c.from || '—'}</span>
                        <span className="text-muted-foreground" aria-hidden="true">→</span>
                        <span className="tabular-nums font-semibold text-destructive">{c.to || '—'}</span>
                      </div>
                    ))}
                  </div>
                )}
                {espanso && visibili.length === 0 && (
                  <p className="px-1 text-[11px] text-muted-foreground">Nessun cambio per le persone scelte.</p>
                )}
              </div>
            )
          })}

          {filtriAttivi && cambiFiltrati.length === 0 && (
            <p className="text-[11px] text-muted-foreground">
              Nessun cambio con questi filtri.{' '}
              <button type="button" onClick={azzeraFiltri} className="font-semibold text-primary">
                Azzera i filtri
              </button>
            </p>
          )}
        </section>
      )}
    </div>
  )
}
