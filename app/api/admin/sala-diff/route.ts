import { NextRequest, NextResponse } from 'next/server'
import { createClient, sessionUser } from '@/lib/supabase/server'
import { isAdmin } from '@/types/database'
import { createAdminSupabase } from '@/lib/supabase/admin'
import { parsePdfSchedule } from '@/lib/pdf-parser'
import { diffSalaMonths, type SalaDiffPair } from '@/lib/sala-diff'
import { listDiffs, saveDiff } from '@/lib/queries/sala-diffs'

export const runtime = 'nodejs'
export const maxDuration = 60

/**
 * /api/admin/sala-diff — SOLO ADMIN (isAdmin, non i manager).
 *
 *  GET  → { pairs } : i confronti salvati (upload automatici e manuali), con
 *                      le SOLE celle cambiate già calcolate all'upload.
 *  POST multipart   pdfA, pdfB, fromDate, toDate, save=1|0 → diff fra due PDF
 *                      dello stesso mese. save=1 (default) lo salva in
 *                      sala_schedule_diffs come confronto manuale col giorno
 *                      di riferimento scelto; save=0 lo mostra e basta.
 */
async function requireAdmin() {
  const supabase = await createClient()
  const user = await sessionUser(supabase)
  if (!user || !isAdmin(user.id)) return null
  return user
}

function chiaveData(p: SalaDiffPair): string {
  return p.to.date ?? p.uploaded_at.slice(0, 10)
}

export async function GET() {
  const user = await requireAdmin()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 })
  try {
    const rows = await listDiffs(createAdminSupabase())
    const pairs: SalaDiffPair[] = rows
      .filter(r => Array.isArray(r.changes))
      .map(r => ({
        id: r.id,
        month: r.month,
        source: r.source,
        uploaded_at: r.uploaded_at,
        from: { label: r.previous_filename ?? '', date: r.from_date },
        to: { label: r.filename ?? '', date: r.to_date },
        changes: r.changes ?? [],
      }))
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
    const fromDate = String(form.get('fromDate') ?? '')
    const toDate = String(form.get('toDate') ?? '')
    const salva = String(form.get('save') ?? '1') === '1'
    if (!(pdfA instanceof File) || !(pdfB instanceof File)) {
      return NextResponse.json({ error: 'Servono due file PDF' }, { status: 400 })
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
      return NextResponse.json({ error: 'Scegli il giorno del PDF di partenza e quello di arrivo' }, { status: 400 })
    }
    if (fromDate.slice(0, 7) !== toDate.slice(0, 7)) {
      return NextResponse.json({ error: 'I due PDF devono essere dello stesso mese' }, { status: 400 })
    }
    if (fromDate > toDate) {
      return NextResponse.json({ error: 'Il giorno di arrivo deve venire dopo quello di partenza' }, { status: 400 })
    }
    const month = toDate.slice(0, 7)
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
