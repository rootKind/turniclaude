import { decodeSalaMonth, isSalaMonthData } from '@/lib/sala-month'

/**
 * DIFFERENZE FRA DUE PDF DELLO STESSO MESE (admin, /admin/differenze).
 *
 * Il confronto è sulle CELLE: per ogni persona e ogni giorno, il codice reale
 * del PDF A contro quello del PDF B. Chi non cambia non compare: escono solo le
 * differenze di turno e le persone che le hanno subite.
 *
 * Nel database si salva SOLO `changes` (una riga per caricamento): il riepilogo
 * per persona si ricava da lì con `resultFromChanges`, senza mai conservare il
 * mese intero.
 */
export interface SalaDiffChange {
  /** Giorno del mese (1-based). */
  day: number
  /** Nome come nei PDF. */
  name: string
  /** Codice nel PDF «da» ('' se la cella era vuota / la persona non c'era). */
  from: string
  /** Codice nel PDF «a». */
  to: string
}

export interface SalaDiffPerson {
  name: string
  /** Giorni in cui il codice è cambiato. */
  changes: number
}

export interface SalaDiffResult {
  changes: SalaDiffChange[]
  /** Persone con almeno una cella cambiata, in ordine di quante ne hanno. */
  persons: SalaDiffPerson[]
  /** Persone presenti solo nel PDF «da» (uscite) o solo nel «a» (entrate). */
  onlyFrom: string[]
  onlyTo: string[]
}

/** Un confronto salvato: upload automatico o manuale da /admin/differenze. */
export interface SalaDiffPair {
  id: string
  month: string
  source: 'upload' | 'manual'
  from: { label: string; date: string | null }
  to: { label: string; date: string | null }
  uploaded_at: string
  changes: SalaDiffChange[]
}

/**
 * Ricava { nome → codici per giorno } dalla forma compatta v2. Un PDF v1
 * (espanso, storico) non ha i codici per persona: lo si dice invece di
 * confrontare il vuoto.
 */
function peopleOf(raw: unknown): Map<string, string[]> {
  if (!isSalaMonthData(raw)) {
    throw new Error('PDF in formato vecchio (v1): le differenze non si possono calcolare')
  }
  const out = new Map<string, string[]>()
  for (const p of decodeSalaMonth(raw)) out.set(p.name, p.days.map(d => (d ?? '').trim()))
  return out
}

/** Riepilogo (persone, entrati/uscite) a partire dalle sole celle cambiate. */
export function resultFromChanges(input: SalaDiffChange[]): SalaDiffResult {
  const changes = [...input].sort((x, y) => x.day - y.day || x.name.localeCompare(y.name, 'it'))
  const perPersona = new Map<string, number>()
  const conUscita = new Set<string>()
  const conEntrata = new Set<string>()
  for (const c of changes) {
    perPersona.set(c.name, (perPersona.get(c.name) ?? 0) + 1)
    if (c.from !== '' && c.to === '') conUscita.add(c.name)
    if (c.from === '' && c.to !== '') conEntrata.add(c.name)
  }
  const persons = [...perPersona]
    .map(([name, count]) => ({ name, changes: count }))
    .sort((x, y) => y.changes - x.changes || x.name.localeCompare(y.name, 'it'))
  const names = [...perPersona.keys()]
  const onlyFrom = names.filter(n => conUscita.has(n) && !conEntrata.has(n)).sort((a, b) => a.localeCompare(b, 'it'))
  const onlyTo = names.filter(n => conEntrata.has(n) && !conUscita.has(n)).sort((a, b) => a.localeCompare(b, 'it'))
  return { changes, persons, onlyFrom, onlyTo }
}

export function diffSalaMonths(rawFrom: unknown, rawTo: unknown): SalaDiffResult {
  const fromMap = peopleOf(rawFrom)
  const toMap = peopleOf(rawTo)
  const names = [...new Set([...fromMap.keys(), ...toMap.keys()])].sort((a, b) => a.localeCompare(b, 'it'))

  const changes: SalaDiffChange[] = []
  for (const name of names) {
    const da = fromMap.get(name)
    const a = toMap.get(name)
    const len = Math.max(da?.length ?? 0, a?.length ?? 0)
    for (let i = 0; i < len; i++) {
      const from = da?.[i] ?? ''
      const to = a?.[i] ?? ''
      if (from === to) continue
      changes.push({ day: i + 1, name, from, to })
    }
  }
  return resultFromChanges(changes)
}
