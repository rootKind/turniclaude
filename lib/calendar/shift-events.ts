// DAL TOKEN DEL GIORNO ALL'EVENTO DI CALENDARIO (richiesta 02/12/2026).
//
// Il token è lo STESSO che disegna /tuoturno («M7S», «N10TIR», «RM», «SpCA»):
// qui non si reinterpreta il PDF, si dà un orario a ciò che l'app già sa. Le
// regole orarie sono quelle della sala (M 6–14, P 14–22, N 22–6, cfr.
// lib/sala-minimi), e la notte FINISCE IL GIORNO DOPO — l'unico punto in cui
// un evento può scivolare fuori dal mese.
//
// DUE FILTRI SEPARATI (richiesta 03/12/2026): `shifts` dice cosa ENTRA in
// agenda, `alarmShifts` cosa SUONA. Un pomeriggio importato senza sveglia è un
// evento normale; una notte non importata non esiste, quindi non ha nemmeno un
// avviso. `alarmShifts` è un sottoinsieme di `shifts`.
//
// RIPOSI: non si importano. La richiesta iniziale li citava pensando ai turni
// STRAORDINARI che cadono su un riposo — quelli sono turni veri nel PDF (M/P/N
// su un giorno che il teorico dava RC) e passano dal ramo normale.
import { classifyAltriToken } from '@/lib/altri-gruppi'
import { parseShiftCode, isShiftWorkCode } from '@/lib/shift-tokens'
import { addDays } from '@/lib/turni-teorici'
import type { IcsEvent } from './ics'

export type ShiftKey = 'M' | 'P' | 'N'

export const SHIFT_KEYS: ShiftKey[] = ['M', 'P', 'N']

export const SHIFT_LABEL: Record<ShiftKey, string> = {
  M: 'Mattina',
  P: 'Pomeriggio',
  N: 'Notte',
}

/** Orari della sala (ora locale di Roma). La notte finisce il giorno dopo. */
export const SHIFT_TIME: Record<ShiftKey, { start: string; end: string }> = {
  M: { start: '06:00', end: '14:00' },
  P: { start: '14:00', end: '22:00' },
  N: { start: '22:00', end: '06:00' },
}

/** Orario generico di una giornata di corso (richiesta 03/12/2026). */
export const COURSE_TIME = { start: '08:30', end: '17:06' } as const

export interface CalendarSettings {
  /** Minuti prima dell'inizio; 0 = nessuna sveglia. */
  alarmMinutes: number
  /** Turni che entrano in calendario. */
  shifts: ShiftKey[]
  /** Turni che ricevono la sveglia (sottoinsieme di `shifts`). */
  alarmShifts: ShiftKey[]
  /** Giornate di corso (famiglia Sp*, cfr. classifyAltriToken). */
  showCourse: boolean
}

export const DEFAULT_CALENDAR_SETTINGS: CalendarSettings = {
  alarmMinutes: 60,
  shifts: ['M', 'P', 'N'],
  alarmShifts: ['M', 'P', 'N'],
  showCourse: false,
}

/** Un giorno della persona: il token reale dal PDF, o il teorico se il mese non ha PDF. */
export interface DayToken {
  date: string
  token: string
  /** true = token TEORICO (mese senza PDF): lo dice nella descrizione dell'evento. */
  theoretical?: boolean
}

export type CalendarEventKind = 'shift' | 'course'

export interface CalendarEvent extends IcsEvent {
  kind: CalendarEventKind
  dateISO: string
}

/** Turno (M/P/N) del token, null se non è un turno di lavoro. */
export function shiftKeyOf(token: string | null | undefined): ShiftKey | null {
  const value = (token ?? '').trim()
  if (!value || !isShiftWorkCode(value)) return null
  const key = value[0].toUpperCase()
  return key === 'M' || key === 'P' || key === 'N' ? key : null
}

/** Sezione del token («M7S» → «7», «MDCO» → «DCO»), '' se il turno è nudo. */
export function sectionOf(token: string | null | undefined): string {
  const value = (token ?? '').trim()
  if (!value || !isShiftWorkCode(value)) return ''
  return parseShiftCode(value).section
}

/** Giornata di corso: la famiglia Sp* (SpCA, SpN, SPW…), la stessa dei corsi in sala. */
export function isCourseToken(token: string | null | undefined): boolean {
  const value = (token ?? '').trim()
  if (!value) return false
  return classifyAltriToken(value) === 'corsi'
}

function sectionSuffix(section: string): string {
  if (!section) return ''
  return /^\d+$/.test(section) ? ` · ${section}°` : ` · ${section.toUpperCase()}`
}

/**
 * Eventi di calendario dei giorni indicati, già filtrati e con la sveglia.
 *
 * `uid` non contiene il codice turno: la chiave è il GIORNO (+ il tipo), così se
 * il PDF corregge il turno l'evento si aggiorna invece di duplicarsi.
 */
export function eventsForDays(
  days: DayToken[],
  settings: CalendarSettings = DEFAULT_CALENDAR_SETTINGS,
  options: { uidDomain?: string; location?: string } = {},
): CalendarEvent[] {
  const domain = options.uidDomain ?? 'turnisala'
  const location = options.location ?? 'Sala C.C.C.'
  const imported = new Set<ShiftKey>(settings.shifts)
  const ringing = new Set<ShiftKey>(settings.alarmShifts)
  const alarmOn = settings.alarmMinutes > 0
  const events: CalendarEvent[] = []

  for (const day of days) {
    const token = (day.token ?? '').trim()
    if (!token) continue
    const date = day.date
    const note = day.theoretical ? ' · turno teorico (mese senza PDF)' : ''

    const shift = shiftKeyOf(token)
    if (shift) {
      if (!imported.has(shift)) continue
      const times = SHIFT_TIME[shift]
      const isNight = shift === 'N'
      events.push({
        kind: 'shift',
        dateISO: date,
        uid: `${date}-turno@${domain}`,
        summary: `${SHIFT_LABEL[shift]}${sectionSuffix(sectionOf(token))}`,
        description: `Turno ${token} · ${location}${note}`,
        location,
        startDate: date,
        startTime: times.start,
        endDate: isNight ? addDays(date, 1) : date,
        endTime: times.end,
        alarmMinutes: alarmOn && ringing.has(shift) ? settings.alarmMinutes : null,
        alarmText: `Turno ${SHIFT_LABEL[shift].toLowerCase()} alle ${times.start}`,
      })
      continue
    }

    if (settings.showCourse && isCourseToken(token)) {
      events.push({
        kind: 'course',
        dateISO: date,
        uid: `${date}-corso@${domain}`,
        summary: `Corso (${token})`,
        description: `Giornata di corso ${token} · ${COURSE_TIME.start}–${COURSE_TIME.end}${note}`,
        location,
        startDate: date,
        startTime: COURSE_TIME.start,
        endDate: date,
        endTime: COURSE_TIME.end,
        // Un corso non è un turno: nessuna sveglia, qualunque sia la scelta.
        alarmMinutes: null,
      })
    }
  }

  return events
}

/** Sveglie effettive: solo per i turni scelti, mai per i corsi. */
export function alarmsCount(events: CalendarEvent[]): number {
  return events.filter(event => (event.alarmMinutes ?? 0) > 0).length
}
