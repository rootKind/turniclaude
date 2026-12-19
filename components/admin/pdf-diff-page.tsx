'use client'
import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, FileDiff, Pencil, Trash2 } from 'lucide-react'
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
 * subite. Si apre dal FAB di /turnisala («Differenze PDF»).
 *
 * Filtri sulla vista: chip delle PERSONE e chip dei GIORNI, multi-selezione,
 * combinabili. Il filtro dei giorni NASCONDE le altre date (la lista mostra
 * solo i giorni scelti); quello delle persone filtra le righe.
 *
 * I confronti salvati si possono modificare nelle date (mese compreso) o
 * eliminare. I due giorni possono essere lo stesso (due versioni dello stesso
 * giorno).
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

/**
 * Giorno di pubblicazione breve „19/12” da YYYY-MM-DD; se cade in un mese diverso
 * da quello del PDF (un PDF di gennaio esce a dicembre) aggiunge l'anno: „19/12/26”.
 * Se manca la data, ricade sull'istante di upload.
 */
function formatGiorno(date: string | null, fallbackIso?: string, mesePdf?: string): string {
  if (!date) return formatQuando(fallbackIso)
  const breve = `${date.slice(8, 10)}/${date.slice(5, 7)}`
  return mesePdf && date.slice(0, 7) !== mesePdf ? `${breve}/${date.slice(2, 4)}` : breve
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
    to: { label: c.to.label, date: c.to.date, uploaded_at: c.to.date ? undefined : c.uploaded_at },
  }
}

function ordinaCoppie(list: SalaDiffPair[]): SalaDiffPair[] {
  const chiave = (p: SalaDiffPair) => p.to.date ?? p.uploaded_at.slice(0, 10)
  return [...list].sort((a, b) => chiave(b).localeCompare(chiave(a)) || b.uploaded_at.localeCompare(a.uploaded_at))
}

/**
 * Giorni di PUBBLICAZIONE: non devono stare nel mese del PDF (gennaio esce a
 * dicembre) né nello stesso mese fra loro (a cavallo di mese).
 */
function erroreGiorni(fromDate: string, toDate: string): string | null {
  if (!fromDate || !toDate) return 'Scegli il giorno di pubblicazione del PDF di partenza e quello di arrivo'
  if (fromDate > toDate) return 'Il giorno di arrivo non può venire prima di quello di partenza'
  return null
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

  // Modifica / eliminazione di un confronto salvato.
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editFrom, setEditFrom] = useState('')
  const [editTo, setEditTo] = useState('')
  const [editError, setEditError] = useState<string | null>(null)
  const [editSaving, setEditSaving] = useState(false)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  const [fileA, setFileA] = useState<File | null>(null)
  const [fileB, setFileB] = useState<File | null>(null)
  const [uploadMonth, setUploadMonth] = useState('')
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

  function apriModifica(c: SalaDiffPair) {
    setDeleteId(null)
    setEditError(null)
    setEditingId(c.id)
    setEditFrom(c.from.date ?? c.to.date ?? c.uploaded_at.slice(0, 10))
    setEditTo(c.to.date ?? c.uploaded_at.slice(0, 10))
  }

  async function salvaModifica(c: SalaDiffPair) {
    const errore = erroreGiorni(editFrom, editTo)
    if (errore) {
      setEditError(errore)
      return
    }
    setEditSaving(true)
    setEditError(null)
    try {
      const r = await fetch('/api/admin/sala-diff', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: c.id, fromDate: editFrom, toDate: editTo }),
      })
      const body = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(body?.error ?? 'Modifica non riuscita')
      const aggiornata = (body as { pair: SalaDiffPair }).pair
      setCoppie(prev => ordinaCoppie((prev ?? []).map(p => (p.id === c.id ? aggiornata : p))))
      if (selectedId === c.id) setVista(vistaDaCoppia(aggiornata))
      setEditingId(null)
    } catch (err) {
      setEditError((err as Error).message)
    } finally {
      setEditSaving(false)
    }
  }

  async function eliminaConfronto(c: SalaDiffPair) {
    setDeleting(true)
    try {
      const r = await fetch(`/api/admin/sala-diff?id=${encodeURIComponent(c.id)}`, { method: 'DELETE' })
      const body = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(body?.error ?? 'Eliminazione non riuscita')
      const rimaste = (coppie ?? []).filter(p => p.id !== c.id)
      setCoppie(rimaste)
      setDeleteId(null)
      if (selectedId === c.id) {
        if (rimaste[0]) {
          setSelectedId(rimaste[0].id)
          setVista(vistaDaCoppia(rimaste[0]))
        } else {
          setSelectedId(null)
          setVista(null)
        }
        azzeraFiltri()
      }
    } catch (err) {
      setListError((err as Error).message)
    } finally {
      setDeleting(false)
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
    if (!file) return
    // Il mese del PDF (quello di cui parlano i turni) lo dice il PDF stesso.
    const mese = await rilevaMese(file)
    if (mese) setUploadMonth(prev => prev || mese)
    // I giorni sono quelli di PUBBLICAZIONE: di norma oggi e ieri, li corregge
    // l'admin (una versione di gennaio può uscire a dicembre).
    if (quale === 'B') {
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
    if (!/^\d{4}-\d{2}$/.test(uploadMonth)) {
      setUploadError('Scegli il mese del PDF (quello di cui parlano i turni)')
      return
    }
    const errore = erroreGiorni(fromDate, toDate)
    if (errore) {
      setUploadError(errore)
      return
    }
    setLoading(true)
    setUploadError(null)
    setError(null)
    try {
      const fd = new FormData()
      fd.append('month', uploadMonth)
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
        const nuova = risposta.pair
        setCoppie(prev => ordinaCoppie([nuova, ...(prev ?? []).filter(p => p.id !== nuova.id)]))
        setSelectedId(nuova.id)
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

  /** Cambi filtrati per i giorni scelti: base dei conteggi per persona. */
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

  /** Tutti i giorni con cambi nel confronto (chip del filtro data). */
  const giorniConCambi = useMemo(() => {
    const set = new Set<number>()
    for (const c of tuttiCambi) set.add(c.day)
    return [...set].sort((a, b) => a - b)
  }, [tuttiCambi])

  /**
   * Giorni mostrati nella lista: col filtro data attivo ESCONO le altre date.
   * Dentro ogni giorno restano solo le persone scelte.
   */
  const giorniMostrati = useMemo(() => {
    const m = new Map<number, SalaDiffChange[]>()
    for (const c of cambiFiltrati) {
      const l = m.get(c.day) ?? []
      l.push(c)
      m.set(c.day, l)
    }
    return [...m.entries()].sort((a, b) => a[0] - b[0])
  }, [cambiFiltrati])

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
            {coppie.map(c => {
              const da = formatGiorno(c.from.date, c.uploaded_at, c.month)
              const a = formatGiorno(c.to.date, c.uploaded_at, c.month)
              const stessoGiorno = !!c.from.date && c.from.date === c.to.date
              const etichetta = `${formatLabel(c.month)} ${da} → ${a}${stessoGiorno ? ' (stesso giorno)' : ''}`
              return (
                <div key={c.id} className="flex flex-col gap-1">
                  <div className="flex items-stretch gap-1">
                    <button
                      type="button"
                      onClick={() => mostraCoppia(c)}
                      aria-pressed={selectedId === c.id}
                      aria-label={`Confronto ${etichetta}`}
                      className={cn(
                        'flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors',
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
                        {da} → {a}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Modifica le date del confronto ${etichetta}`}
                      onClick={() => apriModifica(c)}
                      className="flex w-10 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:text-foreground"
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Elimina il confronto ${etichetta}`}
                      onClick={() => { setEditingId(null); setDeleteId(c.id) }}
                      className="flex w-10 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:text-destructive"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>

                  {editingId === c.id && (
                    <div className="space-y-1.5 rounded-lg border border-border bg-muted/40 px-2.5 py-2">
                      <div className="flex items-end gap-2">
                        <label className="flex-1 text-[11px] text-muted-foreground">
                          Pubblicato il (partenza)
                          <input
                            type="date"
                            aria-label="Nuovo giorno di pubblicazione di partenza"
                            value={editFrom}
                            onChange={e => setEditFrom(e.target.value)}
                            className="mt-0.5 w-full rounded-md border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary"
                          />
                        </label>
                        <label className="flex-1 text-[11px] text-muted-foreground">
                          Pubblicato il (arrivo)
                          <input
                            type="date"
                            aria-label="Nuovo giorno di pubblicazione di arrivo"
                            value={editTo}
                            onChange={e => setEditTo(e.target.value)}
                            className="mt-0.5 w-full rounded-md border border-border bg-background px-2 py-1 text-xs outline-none focus:border-primary"
                          />
                        </label>
                      </div>
                      {editError && <p className="text-[11px] font-medium text-destructive">{editError}</p>}
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="min-h-9 rounded-lg px-2 text-[11px] text-muted-foreground hover:text-foreground"
                        >
                          Annulla
                        </button>
                        <button
                          type="button"
                          onClick={() => void salvaModifica(c)}
                          disabled={editSaving}
                          className="min-h-9 rounded-lg bg-primary px-3 text-[11px] font-semibold text-primary-foreground"
                        >
                          {editSaving ? 'Salvo…' : 'Salva date'}
                        </button>
                      </div>
                    </div>
                  )}

                  {deleteId === c.id && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-2.5 py-1.5 text-[11px]">
                      <span>Eliminare questo confronto?</span>
                      <span className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setDeleteId(null)}
                          className="min-h-9 rounded-lg px-2 text-muted-foreground hover:text-foreground"
                        >
                          Annulla
                        </button>
                        <button
                          type="button"
                          onClick={() => void eliminaConfronto(c)}
                          disabled={deleting}
                          className="min-h-9 rounded-lg bg-destructive px-3 font-semibold text-destructive-foreground"
                        >
                          {deleting ? 'Elimino…' : 'Elimina'}
                        </button>
                      </span>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* Due PDF adesso, col giorno di riferimento */}
      <section className="rounded-xl border bg-card px-3 py-3 space-y-2">
        <p className="text-sm font-semibold">Confronta due PDF</p>
        <p className="text-[11px] leading-snug text-muted-foreground">
          Scegli i due file, il mese del PDF (quello di cui parlano i turni: un PDF di gennaio può uscire a
          dicembre) e il giorno di pubblicazione di ciascuno. Lo stesso giorno va bene: due versioni pubblicate a
          ore diverse. Con «Salva nello storico» il confronto resta nell&apos;elenco qui sopra.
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
          <span className="text-muted-foreground">Mese del PDF</span>
          <input
            type="month"
            aria-label="Mese del PDF"
            value={uploadMonth}
            onChange={e => setUploadMonth(e.target.value)}
            className="rounded-lg border border-border bg-background px-2 py-1.5 text-xs outline-none focus:border-primary"
          />
        </label>
        <label className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-border px-3 text-xs">
          <span className="text-muted-foreground">Pubblicato il (partenza)</span>
          <input
            type="date"
            aria-label="Giorno di pubblicazione del PDF di partenza"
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
          <span className="text-muted-foreground">Pubblicato il (arrivo)</span>
          <input
            type="date"
            aria-label="Giorno di pubblicazione del PDF di arrivo"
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
              {formatGiorno(vista.from.date, vista.from.uploaded_at, vista.month)} → {formatGiorno(vista.to.date, vista.to.uploaded_at, vista.month)}
              {vista.from.date && vista.from.date === vista.to.date && (
                <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">(stesso giorno)</span>
              )}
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
              Tocca una persona o un giorno per filtrare. Puoi sceglierne più di uno e combinare i due filtri.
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
            <div className="space-y-1">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Persone</p>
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
            </div>
          )}

          {giorniConCambi.length > 0 && (
            <div className="space-y-1">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Giorni</p>
              <div className="flex flex-wrap gap-1.5">
                {giorniConCambi.map(day => {
                  const attivo = selGiorni.includes(day)
                  return (
                    <button
                      key={day}
                      type="button"
                      data-giorno-filtro={day}
                      aria-pressed={attivo}
                      aria-label={
                        vista.month
                          ? `Giorno ${String(day).padStart(2, '0')}/${vista.month.split('-')[1]}`
                          : `Giorno ${day}`
                      }
                      onClick={() => toggleGiorno(day)}
                      className={cn(
                        'min-h-8 min-w-9 rounded-full border px-2 text-[11px] tabular-nums transition-colors',
                        attivo
                          ? 'border-primary bg-primary/10 font-semibold text-foreground'
                          : 'border-border text-foreground hover:border-primary/50',
                      )}
                    >
                      {day}
                    </button>
                  )
                })}
              </div>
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

          {giorniMostrati.map(([day, cambi]) => (
            <div key={day} data-diff-giorno={day} className="border-t border-border/60 pt-2">
              <p className="mb-1 flex items-center justify-between gap-2 px-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                <span>
                  {vista.month
                    ? `${String(day).padStart(2, '0')}/${vista.month.split('-')[1]}`
                    : `Giorno ${day}`}
                </span>
                <span className="tabular-nums">{cambi.length}</span>
              </p>
              <div className="flex flex-col gap-1">
                {cambi.map((c, i) => (
                  <div key={`${c.name}-${i}`} data-diff-riga={c.name} className="flex items-center gap-2 text-xs">
                    <span className="flex-1 truncate font-medium">{c.name}</span>
                    <span className="tabular-nums text-muted-foreground">{c.from || '—'}</span>
                    <span className="text-muted-foreground" aria-hidden="true">→</span>
                    <span className="tabular-nums font-semibold text-destructive">{c.to || '—'}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}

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
