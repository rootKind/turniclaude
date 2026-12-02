import { test, expect } from '@playwright/test'
import { buildIcs, escapeIcsText, foldIcsLine, icsUtc, romeOffsetMinutes, romeToUtc } from '../lib/calendar/ics'
import {
  COURSE_TIME,
  eventsForDays,
  isCourseToken,
  sectionOf,
  shiftKeyOf,
  type AlarmMinutes,
  type CalendarSettings,
  type DayToken,
} from '../lib/calendar/shift-events'

// CALENDARIO PERSONALE (02/12/2026, sveglia per turno dal 03/12/2026): la
// logica pura del feed .ics. Niente rete e niente pagina: sono le regole che
// decidono cosa finisce in agenda e quando suona la sveglia, cioè l'unica
// parte che può sbagliare in silenzio (un evento all'ora sbagliata non lo vede
// nessun test end-to-end).

const TUTTI: AlarmMinutes = { M: 60, P: 60, N: 60 }

const SETTINGS: CalendarSettings = {
  shifts: ['M', 'P', 'N'],
  alarmMinutes: TUTTI,
}

function eventi(days: DayToken[], settings: Partial<CalendarSettings> = {}) {
  return eventsForDays(days, { ...SETTINGS, ...settings }, { uidDomain: 'test' })
}

test('orari dei tre turni, e la notte che finisce il giorno dopo', () => {
  const [mattina] = eventi([{ date: '2026-12-02', token: 'M7S' }])
  expect(mattina.kind).toBe('shift')
  expect(mattina.startDate).toBe('2026-12-02')
  expect(mattina.startTime).toBe('06:00')
  expect(mattina.endDate).toBe('2026-12-02')
  expect(mattina.endTime).toBe('14:00')
  expect(mattina.summary).toBe('Mattina · 7°')

  const [pomeriggio] = eventi([{ date: '2026-12-02', token: 'P4S' }])
  expect([pomeriggio.startTime, pomeriggio.endTime]).toEqual(['14:00', '22:00'])

  const [notte] = eventi([{ date: '2026-12-02', token: 'N10TIR' }])
  expect(notte.startTime).toBe('22:00')
  // 22:00 → 06:00 del giorno dopo: l'unico evento che scavalca il mese.
  expect(notte.endDate).toBe('2026-12-03')
  expect(notte.endTime).toBe('06:00')
})

test('il turno nudo non ha sezione, il tutor resta un turno di mattina', () => {
  expect(shiftKeyOf('M7S')).toBe('M')
  expect(sectionOf('M7S')).toBe('7')
  expect(shiftKeyOf('M')).toBe('M')
  expect(sectionOf('M')).toBe('')
  expect(shiftKeyOf('RM')).toBe(null)
  expect(eventi([{ date: '2026-12-02', token: 'M' }])[0].summary).toBe('Mattina')
})

test('importazione e sveglia sono independenti, e la sveglia è PER TURNO', () => {
  const days: DayToken[] = [
    { date: '2026-12-01', token: 'M7S' },
    { date: '2026-12-02', token: 'P7S' },
    { date: '2026-12-03', token: 'N7S' },
  ]

  // Tutti in agenda, ogni turno con il SUO anticipo (e il pomeriggio muto).
  const perTurno = eventi(days, { alarmMinutes: { M: 60, P: 0, N: 15 } })
  expect(perTurno).toHaveLength(3)
  expect(perTurno.map(e => e.alarmMinutes)).toEqual([60, null, 15])

  // Solo le mattine in agenda, e suonano.
  const soloMattine = eventi(days, { shifts: ['M'] })
  expect(soloMattine).toHaveLength(1)
  expect(soloMattine[0].dateISO).toBe('2026-12-01')
  expect(soloMattine[0].alarmMinutes).toBe(60)

  // Tutti in agenda, nessuna sveglia.
  const muto = eventi(days, { alarmMinutes: { M: 0, P: 0, N: 0 } })
  expect(muto).toHaveLength(3)
  expect(muto.every(e => e.alarmMinutes === null)).toBe(true)
})

test('i corsi entrano sempre a 08:30–17:06, i riposi mai', () => {
  const days: DayToken[] = [
    { date: '2026-12-04', token: 'RC' },
    { date: '2026-12-05', token: 'SpCA' },
    { date: '2026-12-06', token: 'A' },
  ]
  // Nessuna opzione: il corso c'è comunque, riposo e assenza non producono nulla.
  const eventiGrezzi = eventi(days)
  expect(eventiGrezzi).toHaveLength(1)

  const [corso] = eventiGrezzi
  expect(corso.summary).toBe('Corso (SpCA)')
  expect([corso.startTime, corso.endTime]).toEqual([COURSE_TIME.start, COURSE_TIME.end])
  expect(corso.startDate).toBe('2026-12-05')
  expect(corso.endDate).toBe('2026-12-05')
  expect(corso.alarmMinutes).toBeNull() // il corso non suona, mai

  expect(isCourseToken('SpCA')).toBe(true)
  expect(isCourseToken('SPW')).toBe(true)
  expect(isCourseToken('ISpN')).toBe(false) // istruttore, non corso
  expect(isCourseToken('M7S')).toBe(false)
})

test('il turno straordinario su un riposo è un turno normale', () => {
  // Il PDF dice M7S in un giorno che il teorico dava RC: passa dal ramo turni.
  const [evento] = eventi([{ date: '2026-12-07', token: 'M7S' }])
  expect(evento.kind).toBe('shift')
  expect(evento.alarmMinutes).toBe(60)
})

test('lo stesso giorno corretto dal PDF aggiorna l’evento, non ne crea un secondo', () => {
  const [prima] = eventi([{ date: '2026-12-02', token: 'M7S' }])
  const [dopo] = eventi([{ date: '2026-12-02', token: 'P7S' }])
  expect(dopo.uid).toBe(prima.uid)
  expect(dopo.summary).not.toBe(prima.summary)
})

test('il giorno teorico lo dice nella descrizione', () => {
  const [evento] = eventi([{ date: '2026-12-02', token: 'M7S', theoretical: true }])
  expect(evento.description).toContain('teorico')
})

test('Europe/Rome: ora solare e ora legale', () => {
  expect(romeOffsetMinutes(Date.UTC(2026, 0, 15, 12))).toBe(60)   // CET
  expect(romeOffsetMinutes(Date.UTC(2026, 6, 15, 12))).toBe(120)  // CEST
  // 06:00 a Roma è 05:00Z d'inverno e 04:00Z d'estate.
  expect(icsUtc(romeToUtc('2026-01-15', '06:00'))).toBe('20260115T050000Z')
  expect(icsUtc(romeToUtc('2026-07-15', '06:00'))).toBe('20260715T040000Z')
  // Il giorno del cambio (29/03/2026): le 02:00 non esistono, ma le 06:00 sì.
  expect(icsUtc(romeToUtc('2026-03-29', '06:00'))).toBe('20260329T040000Z')
  expect(icsUtc(romeToUtc('2026-10-25', '06:00'))).toBe('20261025T050000Z')
})

test('l’ICS è valido: CRLF, righe entro 75 ottetti, sveglia e orari veri', () => {
  const events = [
    ...eventi([{ date: '2026-01-15', token: 'M7S' }]),
    ...eventi([{ date: '2026-01-16', token: 'SpCA' }]),
  ]
  const ics = buildIcs(events, { calendarName: 'Turni Prova', now: new Date(Date.UTC(2026, 0, 1)) })

  expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true)
  expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true)
  expect(ics).not.toMatch(/[^\r]\n/) // niente LF solitari
  expect(ics).toContain('DTSTART:20260115T050000Z')
  expect(ics).toContain('DTEND:20260115T130000Z')
  expect(ics).toContain('TRIGGER:-PT60M')
  // Corso: 08:30–17:06 di Roma (CET) = 07:30–16:06Z.
  expect(ics).toContain('DTSTART:20260116T073000Z')
  expect(ics).toContain('DTEND:20260116T160600Z')
  expect(ics).toContain('X-WR-CALNAME:Turni Prova')

  const encoder = new TextEncoder()
  for (const line of ics.split('\r\n')) {
    expect(encoder.encode(line).length).toBeLessThanOrEqual(75)
  }
})

test('virgole e punti e virgola non rompono il file, le righe lunghe si spezzano', () => {
  expect(escapeIcsText('Turno M7S, sala; via\\qui')).toBe('Turno M7S\\, sala\\; via\\\\qui')
  expect(escapeIcsText('prima\nseconda')).toBe('prima\\nseconda')

  const lunga = `DESCRIPTION:${'à'.repeat(120)}`
  const spezzata = foldIcsLine(lunga)
  const righe = spezzata.split('\r\n')
  expect(righe.length).toBeGreaterThan(1)
  for (const riga of righe.slice(1)) expect(riga.startsWith(' ')).toBe(true)
  const encoder = new TextEncoder()
  for (const riga of righe) expect(encoder.encode(riga).length).toBeLessThanOrEqual(75)
  // Ricomposta, la riga è identica all'originale.
  expect(righe[0] + righe.slice(1).map(r => r.slice(1)).join('')).toBe(lunga)
})

test('senza sveglia configurata non c’è nessun VALARM', () => {
  const ics = buildIcs(eventi([{ date: '2026-01-15', token: 'M7S' }], { alarmMinutes: { M: 0, P: 0, N: 0 } }))
  expect(ics).not.toContain('BEGIN:VALARM')
})
