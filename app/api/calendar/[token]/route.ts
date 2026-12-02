// IL FEED .ics DI UNA PERSONA (richiesta 02/12/2026).
//
// Pubblico per necessità: Google e Apple scaricano il calendario dai loro
// server, non dal telefono, quindi non c'è sessione da presentare. Il segreto è
// il token nell'URL (uuid, rigenerabile): chi lo ha vede i turni di quella
// persona, nessun altro. Il token NON è su `users` (leggibile da tutti gli
// autenticati) ma su `user_calendar_feeds`, che ha la RLS per riga propria.
//
// Si legge con la service-role SOLO qui, per risolvere token → persona e per
// leggere la materia prima che nel client prepara /tuoturno (mesi PDF v2,
// albero squadre, predittore). La fonte dei turni è la stessa dell'app: riga
// REALE del PDF del mese, altrimenti TEORICO (albero, poi predizione dalla
// storia) — quello che si vede in /tuoturno è quello che finisce in agenda.
import { createHash } from 'node:crypto'
import { createAdminSupabase } from '@/lib/supabase/admin'
import { fetchShiftTeamTree } from '@/lib/queries/shift-teams'
import { buildDuplicateCognomi } from '@/lib/utils'
import { buildBareOwners } from '@/lib/shift-teams-matching'
import { buildPersonTheoretical, predictTheoreticalMonth } from '@/lib/person-cycle'
import { decodeSalaMonth, findMonthPerson, type MonthPersonShifts } from '@/lib/sala-month'
import { theoreticalTokenFor } from '@/lib/person-shift'
import { buildIcs } from '@/lib/calendar/ics'
import { eventsForDays, SHIFT_KEYS, type DayToken, type ShiftKey } from '@/lib/calendar/shift-events'
import type { SalaMonthData, UserProfile } from '@/types/database'

export const dynamic = 'force-dynamic'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Quanti mesi in avanti, sempre arrotondati alla FINE DELL'ANNO (vedi `last`):
 * due anni di turni in agenda, ~530 eventi e ~150 KB, un quinto dell'1 MB che
 * Google accetta su un file. Oltre è previsione del ciclo, non PDF.
 */
const MONTHS_AHEAD = 24
/** Un mese indietro, per ritrovare i turni appena passati. */
const MONTHS_BEHIND = 1

function isoOf(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function monthOf(date: Date): string {
  return isoOf(date).slice(0, 7)
}

function notFound(): Response {
  return new Response('Calendario non trovato.', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params
  if (!UUID_RE.test(token)) return notFound()

  const supabase = createAdminSupabase()

  const { data: feed } = await supabase
    .from('user_calendar_feeds')
    .select('user_id, shifts, alarm_m, alarm_p, alarm_n')
    .eq('token', token)
    .maybeSingle()
  if (!feed) return notFound()

  const { data: profileRow } = await supabase
    .from('users')
    .select('id, nome, cognome')
    .eq('id', feed.user_id)
    .maybeSingle()
  if (!profileRow) return notFound()
  const profile = profileRow as Pick<UserProfile, 'id' | 'nome' | 'cognome'>

  const [{ data: userRows }, { data: monthRows }, tree] = await Promise.all([
    supabase.from('users').select('id, nome, cognome'),
    supabase.from('sala_schedule').select('month, schedule'),
    fetchShiftTeamTree(supabase),
  ])

  const users = (userRows ?? []) as Array<Pick<UserProfile, 'id' | 'nome' | 'cognome'>>
  const duplicateCognomi = buildDuplicateCognomi(users)
  const bareOwners = buildBareOwners(tree, duplicateCognomi, users)

  // Solo i mesi in forma compatta v2 (quelli con le righe teoriche): gli altri
  // non servono né al predittore né alla riga reale.
  const months = new Map<string, SalaMonthData>()
  for (const row of monthRows ?? []) {
    const raw = row.schedule as unknown
    if (raw && typeof raw === 'object' && (raw as { v?: unknown }).v === 2) {
      months.set(row.month as string, raw as SalaMonthData)
    }
  }
  const people = new Map<string, MonthPersonShifts[]>()
  for (const [month, data] of months) people.set(month, decodeSalaMonth(data))

  const theoreticalSource = buildPersonTheoretical(months, profile, duplicateCognomi, bareOwners)

  const turni = (value: unknown): ShiftKey[] =>
    ((value ?? []) as string[]).filter((key): key is ShiftKey => (SHIFT_KEYS as string[]).includes(key))
  // Minuti per turno, 1–60 come la rotella del pannello; 0 = quel turno muto.
  const minuti = (value: unknown): number => Math.min(60, Math.max(0, Math.round(Number(value ?? 0) || 0)))
  const settings = {
    shifts: turni(feed.shifts),
    alarmMinutes: {
      M: minuti(feed.alarm_m),
      P: minuti(feed.alarm_p),
      N: minuti(feed.alarm_n),
    },
  }

  const days: DayToken[] = []
  const today = new Date()
  const cursor = new Date(today.getFullYear(), today.getMonth() - MONTHS_BEHIND, 1)
  // Arrotondamento a fine anno: oggi +24 mesi cade il 02/12/2028, e la finestra
  // arriva al 31/12/2028. Il taglio è uno solo per tutti e non cade a metà
  // stagione, così chi apre il pannello a gennaio e chi a dicembre vedono la
  // stessa fine (e lo stesso ETag per le parti in comune).
  const horizon = new Date(today.getFullYear(), today.getMonth() + MONTHS_AHEAD, 1)
  const last = new Date(horizon.getFullYear() + 1, 0, 1)

  while (cursor < last) {
    const month = monthOf(cursor)
    const monthPeople = people.get(month)
    // Il mese col PDF è la verità: se la persona non c'è, il mese resta vuoto e
    // si ricade sul teorico solo come fa /tuoturno (nessuna riga reale).
    const person = monthPeople ? findMonthPerson(monthPeople, profile, duplicateCognomi, bareOwners) : null

    let prediction: string[] | null = null
    const daysInMonth = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate()

    for (let day = 1; day <= daysInMonth; day++) {
      const date = `${month}-${String(day).padStart(2, '0')}`

      if (person) {
        const token = person.days[day - 1] ?? ''
        if (token) days.push({ date, token })
        continue
      }

      const fromTree = theoreticalTokenFor(tree, profile, date, duplicateCognomi, bareOwners)
      if (fromTree) {
        days.push({ date, token: fromTree, theoretical: true })
        continue
      }
      if (!prediction) prediction = predictTheoreticalMonth(theoreticalSource, month)
      const guess = prediction[day - 1] ?? ''
      if (guess) days.push({ date, token: guess, theoretical: true })
    }

    cursor.setMonth(cursor.getMonth() + 1)
  }

  const events = eventsForDays(days, settings, {
    uidDomain: 'turnisala.cal',
    location: 'Sala C.C.C.',
  })

  const surname = (profile.cognome ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  const calendarName = `Turni ${[profile.cognome, profile.nome].filter(Boolean).join(' ') || 'Sala C.C.C.'}`
  const body = buildIcs(events, { calendarName })

  const download = new URL(request.url).searchParams.get('download') === '1'
  // ETag sul CONTENUTO (eventi + nome del calendario), non sul corpo: il corpo
  // porta DTSTAMP = adesso, quindi cambierebbe a ogni richiesta e nessun
  // client avrebbe mai un «non è cambiato niente». Così quando il PDF e le
  // impostazioni restano quelli il feed risponde 304 e l'aggiornamento di
  // Google/Apple non costa niente — la frequenza con cui loro interrogano non
  // la decidiamo noi, ma una risposta «identico» la sappiamo dare in un colpo.
  const etag = `W/"${createHash('sha1')
    .update(JSON.stringify({ calendarName, events }))
    .digest('hex')
    .slice(0, 32)}"`
  const headers: Record<string, string> = {
    'Content-Type': 'text/calendar; charset=utf-8',
    'Cache-Control': download ? 'no-store' : 'public, max-age=900',
    ETag: etag,
  }
  const ifNoneMatch = request.headers.get('if-none-match')
  if (!download && ifNoneMatch && ifNoneMatch.split(',').some(value => value.trim() === etag)) {
    return new Response(null, { status: 304, headers })
  }
  if (download) {
    headers['Content-Disposition'] = `attachment; filename="turni-${surname || 'sala'}.ics"`
  } else {
    // In abbonamento (`cid`, `webcal`) alcuni lettori vogliono un nome: senza
    // `Content-Disposition` Google usa l'ultimo pezzo del percorso («<token>»),
    // che in agenda diventa il nome del calendario.
    headers['Content-Disposition'] = `inline; filename="turni-${surname || 'sala'}.ics"`
  }

  return new Response(body, { status: 200, headers })
}

