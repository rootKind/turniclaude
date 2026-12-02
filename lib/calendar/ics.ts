// CALENDARIO PERSONALE — generatore .ics (richiesta 02/12/2026).
//
// PERCHÉ UN FILE .ics E NON LE API DI GOOGLE: l'unica strada che parla sia con
// Google Calendar sia con Apple Calendar senza OAuth, senza client id e senza
// un token da custodire è il formato iCalendar. Google e Apple lo leggono
// entrambi, e iOS lo legge anche come ABBONAMENTO (`webcal://`), che si
// aggiorna da solo.
//
// ORARI IN UTC, NON CON `TZID`: qui non c'è una VTIMEZONE da mantenere e non
// c'è il rischio di sbagliare l'ora legale — la conversione la fa
// `romeToUtc` con il fuso vero di Europe/Rome (CET +1, CEST +2) e nell'ICS
// finiscono istanti assoluti (`...Z`). Un `TZID` senza VTIMEZONE, al contrario,
// è interpretato dall'app che legge: Google lo risolve, altri no.
const CRLF = '\r\n'

export interface IcsEvent {
  /** Identificatore STABILE: stesso evento = stesso UID (l'aggiornamento sostituisce, non duplica). */
  uid: string
  summary: string
  description?: string
  location?: string
  /** Giorno ISO «YYYY-MM-DD» dell'inizio. */
  startDate: string
  /** Ora locale «HH:MM». Assente = evento di TUTTA LA GIORNATA. */
  startTime?: string
  /** Giorno ISO della fine (per la notte è il giorno dopo). */
  endDate?: string
  endTime?: string
  /** Minuti prima dell'inizio. null/0 = nessuna sveglia. */
  alarmMinutes?: number | null
  /** Testo della sveglia (default: il titolo dell'evento). */
  alarmText?: string
}

export interface IcsOptions {
  calendarName?: string
  /** Istante di generazione (DTSTAMP). Nei test è fisso. */
  now?: Date
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

/** Escape del testo iCalendar: virgola, punto e virgola, barra rovescia e a capo. */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n')
}

/**
 * Spezza una riga a 75 OTTETTI (non caratteri), come vuole la RFC: una «è» in
 * UTF-8 pesa due ottetti e spezzarla a metà la renderebbe illeggibile.
 * Le continuazioni si riconoscono dal primo spazio, che conta nel limite.
 */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder()
  if (encoder.encode(line).length <= 75) return line
  const chunks: string[] = []
  let current = ''
  let bytes = 0
  for (const char of line) {
    const size = encoder.encode(char).length
    const limit = chunks.length === 0 ? 75 : 74 // la continuazione paga lo spazio iniziale
    if (bytes + size > limit) {
      chunks.push(current)
      current = ''
      bytes = 0
    }
    current += char
    bytes += size
  }
  if (current) chunks.push(current)
  return chunks.join(`${CRLF} `)
}

/**
 * Scostamento di Europe/Rome rispetto a UTC, in minuti, per un istante UTC.
 * `longOffset` esiste su Node 18+ e su tutti i browser moderni («GMT+02:00»).
 */
export function romeOffsetMinutes(utcMs: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Rome',
    timeZoneName: 'longOffset',
  }).formatToParts(new Date(utcMs))
  const name = parts.find(part => part.type === 'timeZoneName')?.value ?? 'GMT+00:00'
  const match = name.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/)
  if (!match) return 0
  const sign = match[1] === '-' ? -1 : 1
  return sign * (Number(match[2]) * 60 + Number(match[3] ?? 0))
}

/**
 * «2026-12-02» + «06:00» (ora di Roma) → istante UTC.
 * Il primo tentativo sbaglia di un'ora nei giorni di cambio dell'ora legale
 * (lo scostamento si misura a partire dall'istante GIUSTO): si ricalcola una
 * volta sulla stima corretta, che è sufficiente perché lo scostamento cambia
 * sempre di un'ora esatta.
 */
export function romeToUtc(dateISO: string, time: string): Date {
  const [year, month, day] = dateISO.split('-').map(Number)
  const [hours, minutes] = time.split(':').map(Number)
  const wall = Date.UTC(year, month - 1, day, hours, minutes)
  const first = wall - romeOffsetMinutes(wall) * 60_000
  const second = wall - romeOffsetMinutes(first) * 60_000
  return new Date(second)
}

/** Istante UTC in forma iCalendar: `20261202T050000Z`. */
export function icsUtc(date: Date): string {
  return `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}`
    + `T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
}

/** Giorno ISO → `20261202` (per gli eventi di tutta la giornata). */
export function icsDateOnly(dateISO: string): string {
  return dateISO.replace(/-/g, '')
}

export function buildIcs(events: IcsEvent[], options: IcsOptions = {}): string {
  const stamp = icsUtc(options.now ?? new Date())
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Turni Sala C.C.C.//Calendario turni//IT',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(options.calendarName ?? 'Turni Sala C.C.C.')}`,
    'X-WR-TIMEZONE:Europe/Rome',
    // Gli abbonamenti li interroga l'app che legge (Google 12–24 h, Apple ~1 h):
    // questi due suggerimenti li rispettano solo alcuni lettori, ma non fanno male.
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
  ]

  for (const event of events) {
    lines.push('BEGIN:VEVENT')
    lines.push(`UID:${event.uid}`)
    lines.push(`DTSTAMP:${stamp}`)
    if (event.startTime) {
      lines.push(`DTSTART:${icsUtc(romeToUtc(event.startDate, event.startTime))}`)
    } else {
      lines.push(`DTSTART;VALUE=DATE:${icsDateOnly(event.startDate)}`)
    }
    if (event.endTime) {
      lines.push(`DTEND:${icsUtc(romeToUtc(event.endDate ?? event.startDate, event.endTime))}`)
    } else {
      lines.push(`DTEND;VALUE=DATE:${icsDateOnly(event.endDate ?? event.startDate)}`)
    }
    lines.push(`SUMMARY:${escapeIcsText(event.summary)}`)
    if (event.description) lines.push(`DESCRIPTION:${escapeIcsText(event.description)}`)
    if (event.location) lines.push(`LOCATION:${escapeIcsText(event.location)}`)
    lines.push('TRANSP:OPAQUE')
    lines.push('SEQUENCE:0')
    if (event.alarmMinutes && event.alarmMinutes > 0) {
      lines.push('BEGIN:VALARM')
      lines.push('ACTION:DISPLAY')
      lines.push(`TRIGGER:-PT${Math.round(event.alarmMinutes)}M`)
      lines.push(`DESCRIPTION:${escapeIcsText(event.alarmText ?? event.summary)}`)
      lines.push('END:VALARM')
    }
    lines.push('END:VEVENT')
  }

  lines.push('END:VCALENDAR')
  return lines.map(foldIcsLine).join(CRLF) + CRLF
}
