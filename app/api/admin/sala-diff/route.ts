import { NextRequest, NextResponse } from 'next/server'
import { createClient, sessionUser } from '@/lib/supabase/server'
import { isAdmin } from '@/types/database'
import { createAdminSupabase } from '@/lib/supabase/admin'
import { parsePdfSchedule } from '@/lib/pdf-parser'
import { diffSalaMonths, type SalaDiffPair } from '@/lib/sala-diff'
import { deleteDiff, listDiffs, saveDiff, updateDiffDates, type SalaDiffRow } from '@/lib/queries/sala-diffs'

export const runtime = 'nodejs'
export const maxDuration = 60

/**
 * /api/admin/sala-diff — SOLO ADMIN (isAdmin, non i manager).
 *
 *  GET    → { pairs } : i confronti salvati (upload automatici e manuali), con
 *                       le SOLE celle cambiate già calcolate all'upload.
 *  POST   multipart pdfA, pdfB, month, fromDate, toDate, save=1|0 → diff fra due
 *                       PDF dello stesso mese. `month` è il MESE DEL PDF (quello
 *                       di cui parlano i turni: anche successivo a quello in cui
 *                       viene pubblicato), `fromDate`/`toDate` sono i GIORNI DI
 *                       PUBBLICAZIONE, non legati al mese del PDF. save=1 (default)
 *                       lo salva come confronto manuale; save=0 lo mostra e basta.
 *                       I due giorni possono essere lo stesso.
 *  PATCH  JSON { id, fromDate, toDate } → cambia i giorni di pubblicazione di un
 *                       confronto salvato; il mese del PDF resta com'è.
 *  DELETE ?id=…      → elimina un confronto salvato.
 */
async function requireAdmin() {
  const supabase = await createClient()
  const user = await sessionUser(supabase)
  if (!user || !isAdmin(user.id)) return null
  return user
}

/** Giorni di pubblicazione: liberi, anche fuori dal mese del PDF (gennaio esce a dicembre). */
function erroreGiorni(fromDate: string, toDate: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
    return 'Scegli il giorno di pubblicazione del PDF di partenza e quello di arrivo'
  }
  if (fromDate > toDate) {
    return 'Il giorno di arrivo non può venire prima di quello di partenza'
  }
  return null
}

function pairDaRiga(r: SalaDiffRow): SalaDiffPair | null {
  if (!Array.isArray(r.changes)) return null
  return {
    id: r.id,
    month: r.month,
    source: r.source,
    uploaded_at: r.uploaded_at,
    from: { label: r.previous_filename ?? '', date: r.from_date },
    to: { label: r.filename ?? '', date: r.to_date },
    changes: r.changes,
  }
}

function chiaveData(p: SalaDiffPair): string {
  return p.to.date ?? p.uploaded_at.slice(0, 10)
}

export async function GET() {
  const user = await requireAdmin()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 })
  try {
    const rows = await listDiffs(createAdminSupabase())
    const pairs = rows.map(pairDaRiga).filter((p): p is SalaDiffPair => p !== null)
    pairs.sort((a, b) => chiaveData(b).localeCompare(chiaveData(a)) || b.uploaded_at.localeCompare(a.uploaded_at))
    return NextResponse.json({ pairs })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const user = await requireAdmin()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 })
  try {
    const form = await req.formData()
    const pdfA = form.get('pdfA')
    const pdfB = form.get('pdfB')
    const month = String(form.get('month') ?? '')
    const fromDate = String(form.get('fromDate') ?? '')
    const toDate = String(form.get('toDate') ?? '')
    const salva = String(form.get('save') ?? '1') === '1'
    if (!(pdfA instanceof File) || !(pdfB instanceof File)) {
      return NextResponse.json({ error: 'Servono due file PDF' }, { status: 400 })
    }
    if (!/^\d{4}-\d{2}$/.test(month)) {
      return NextResponse.json({ error: 'Scegli il mese del PDF (quello di cui parlano i turni)' }, { status: 400 })
    }
    const errore = erroreGiorni(fromDate, toDate)
    if (errore) return NextResponse.json({ error: errore }, { status: 400 })
    const [a, b] = await Promise.all([
      parsePdfSchedule(Buffer.from(await pdfA.arrayBuffer()), month),
      parsePdfSchedule(Buffer.from(await pdfB.arrayBuffer()), month),
    ])
    const diff = diffSalaMonths(a.data ?? a.schedule, b.data ?? b.schedule)
    let pair: SalaDiffPair | null = null
    if (salva) {
      const id = await saveDiff(createAdminSupabase(), {
        month,
        source: 'manual',
        filename: pdfB.name,
        previousFilename: pdfA.name,
        fromDate,
        toDate,
        changes: diff.changes,
        userId: user.id,
      })
      pair = {
        id: id ?? '',
        month,
        source: 'manual',
        uploaded_at: new Date().toISOString(),
        from: { label: pdfA.name, date: fromDate },
        to: { label: pdfB.name, date: toDate },
        changes: diff.changes,
      }
    }
    return NextResponse.json({
      diff,
      month,
      from: { label: pdfA.name, date: fromDate },
      to: { label: pdfB.name, date: toDate },
      pair,
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 })
  }
}

export async function PATCH(req: NextRequest) {
  const user = await requireAdmin()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 })
  try {
    const body = await req.json().catch(() => ({}))
    const id = String(body?.id ?? '')
    const fromDate = String(body?.fromDate ?? '')
    const toDate = String(body?.toDate ?? '')
    if (!id) return NextResponse.json({ error: 'Confronto mancante' }, { status: 400 })
    const errore = erroreGiorni(fromDate, toDate)
    if (errore) return NextResponse.json({ error: errore }, { status: 400 })
    const row = await updateDiffDates(createAdminSupabase(), id, fromDate, toDate)
    const pair = row ? pairDaRiga(row) : null
    if (!pair) return NextResponse.json({ error: 'Confronto non trovato' }, { status: 404 })
    return NextResponse.json({ pair })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 })
  }
}

export async function DELETE(req: NextRequest) {
  const user = await requireAdmin()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 })
  const id = req.nextUrl.searchParams.get('id') ?? ''
  if (!id) return NextResponse.json({ error: 'Confronto mancante' }, { status: 400 })
  try {
    await deleteDiff(createAdminSupabase(), id)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 })
  }
}
