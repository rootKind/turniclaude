import { decodeSalaMonth, isSalaMonthData } from '@/lib/sala-month'

/**
 * DIFFERENZE FRA DUE PDF DELLO STESSO MESE (admin, /admin/differenze).
 *
 * Il confronto è sulle CELLE: per ogni persona e ogni giorno, il codice reale
 * del PDF A contro quello del PDF B. Chi non cambia non compare: escono solo le
 * differenze di turno e le persone che le hanno subite.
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
  /** Persone presenti solo nel PDF «da» (usciti) o solo nel «a» (entrati). */
  onlyFrom: string[]
  onlyTo: string[]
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

export function diffSalaMonths(rawFrom: unknown, rawTo: unknown): SalaDiffResult {
  const fromMap = peopleOf(rawFrom)
  const toMap = peopleOf(rawTo)
  const names = [...new Set([...fromMap.keys(), ...toMap.keys()])].sort((a, b) => a.localeCompare(b, 'it'))

  const changes: SalaDiffChange[] = []
  const onlyFrom: string[] = []
  const onlyTo: string[] = []
  const perPersona = new Map<string, number>()

  for (const name of names) {
    const da = fromMap.get(name)
    const a = toMap.get(name)
    if (da && !a) onlyFrom.push(name)
    if (!da && a) onlyTo.push(name)
    const len = Math.max(da?.length ?? 0, a?.length ?? 0)
    let n = 0
    for (let i = 0; i < len; i++) {
      const from = da?.[i] ?? ''
      const to = a?.[i] ?? ''
      if (from === to) continue
      changes.push({ day: i + 1, name, from, to })
      n++
    }
    if (n > 0) perPersona.set(name, n)
  }

  changes.sort((x, y) => x.day - y.day || x.name.localeCompare(y.name, 'it'))
  const persons = [...perPersona]
    .map(([name, count]) => ({ name, changes: count }))
    .sort((x, y) => y.changes - x.changes || x.name.localeCompare(y.name, 'it'))

  return { changes, persons, onlyFrom, onlyTo }
}
