import { NextRequest, NextResponse } from 'next/server'
import { createClient, sessionUser } from '@/lib/supabase/server'
import { isAdmin } from '@/types/database'
import { parsePdfSchedule } from '@/lib/pdf-parser'
import { upsertSalaSchedule, saveUploadHistory } from '@/lib/queries/sala-schedule'
import { lastUploadDiff, saveDiff } from '@/lib/queries/sala-diffs'
import { createAdminSupabase } from '@/lib/supabase/admin'
import { diffSalaMonths, type SalaDiffChange } from '@/lib/sala-diff'
import { computeShiftCleanup, type ShiftCleanupCandidate } from '@/lib/queries/shift-cleanup'

export const runtime = 'nodejs'
export const maxDuration = 60

/** Giorno YYYY-MM-DD fuso di Roma (il server può girare in UTC). */
function dataRoma(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(d)
}

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const user = await sessionUser(supabase)

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 403 })
  }

  if (!isAdmin(user.id)) {
    const { data: profile } = await supabase.from('users').select('is_manager').eq('id', user.id).single()
    if (!profile?.is_manager) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 })
    }
  }

  const formData = await req.formData()
  const file = formData.get('pdf') as File | null
  const month = formData.get('month') as string | null

  if (!file || !month) {
    return NextResponse.json({ error: 'Missing pdf or month' }, { status: 400 })
  }

  if (!/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: 'Invalid month format (YYYY-MM)' }, { status: 400 })
  }

  const arrayBuffer = await file.arrayBuffer()
  const buffer = Buffer.from(arrayBuffer)

  const result = await parsePdfSchedule(buffer, month)

  // DIFFERENZE col caricamento precedente dello stesso mese: si calcolano
  // PRIMA di sovrascrivere sala_schedule (è lui il termine di paragone) e si
  // salva SOLO la lista delle celle cambiate — non il mese intero. Service role
  // e best-effort come il cleanup: se qualcosa va storto, il caricamento resta valido.
  // I PDF escono di norma uno al giorno: il giorno di riferimento del PDF «a» è
  // oggi (Europe/Rome), quello del «da» è il giorno dell'upload precedente.
  const admin = createAdminSupabase()
  const toDate = dataRoma(new Date())
  let changes: SalaDiffChange[] | null = null
  let previousFilename: string | null = null
  let fromDate: string | null = null
  try {
    const { data: prev } = await admin.from('sala_schedule').select('schedule').eq('month', month).maybeSingle()
    const ultimo = await lastUploadDiff(admin, month)
    previousFilename = ultimo?.filename ?? null
    fromDate = ultimo ? (ultimo.to_date ?? dataRoma(new Date(ultimo.uploaded_at))) : null
    if (prev?.schedule && result.data) {
      changes = diffSalaMonths(prev.schedule, result.data).changes
    }
  } catch (err) {
    console.error('Differenze col caricamento precedente non calcolate', err)
  }

  await upsertSalaSchedule(supabase, result, user.id)
  await saveUploadHistory(supabase, month, file.name, user.id)
  try {
    await saveDiff(admin, {
      month,
      source: 'upload',
      filename: file.name,
      previousFilename,
      fromDate,
      toDate,
      changes,
      userId: user.id,
    })
  } catch (err) {
    console.error('Differenze del PDF non salvate', err)
  }

  // Count DISTINCT people, not days: result.schedule is keyed by day (1..31).
  const persons = new Set<string>()
  for (const day of Object.values(result.schedule)) {
    for (const section of Object.values(day.sections ?? {})) {
      for (const shift of Object.values(section ?? {})) {
        for (const list of [shift.surnames?.T ?? [], shift.surnames?.S ?? [], shift.surnames?.noSlot ?? [], shift.tirocinanti ?? []]) {
          for (const name of list) {
            if (name) persons.add(name)
          }
        }
      }
    }
    for (const name of day.altriPresenti ?? []) {
      if (name) persons.add(name)
    }
  }

  // Richieste di cambio già esaudite dal calendario appena caricato: il client
  // mostra un popup con l'elenco e chiede conferma prima di eliminarle.
  // Best-effort: un errore qui non deve far fallire l'upload del PDF.
  let cleanup: { count: number; candidates: ShiftCleanupCandidate[] } = { count: 0, candidates: [] }
  try {
    const candidates = await computeShiftCleanup(supabase, month, result.schedule)
    cleanup = { count: candidates.length, candidates }
  } catch (err) {
    console.error('Shift cleanup preview failed', err)
  }

  return NextResponse.json({ ok: true, month, persons: persons.size, cleanup })
}
