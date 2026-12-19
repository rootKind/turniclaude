import { NextRequest, NextResponse } from 'next/server'
import { createClient, sessionUser } from '@/lib/supabase/server'
import { isAdmin } from '@/types/database'
import { createAdminSupabase } from '@/lib/supabase/admin'
import { parsePdfSchedule } from '@/lib/pdf-parser'
import { diffSalaMonths, type SalaDiffChange } from '@/lib/sala-diff'
import { listMonthDiffs } from '@/lib/queries/sala-diffs'

export const runtime = 'nodejs'
export const maxDuration = 60

/**
 * /api/admin/sala-diff — SOLO ADMIN (isAdmin, non i manager).
 *
 *  GET  → { pairs } : le coppie consecutive già calcolate all'upload. Nel
 *                      database c'è solo la lista delle celle cambiate
 *                      (sala_schedule_diffs): il diff non si ricalcola qui.
 *  POST multipart   pdfA, pdfB, month → diff al volo fra due PDF, NON salvato.
 */
async function requireAdmin() {
  const supabase = await createClient()
  const user = await sessionUser(supabase)
  if (!user || !isAdmin(user.id)) return null
  return user
}

export interface SalaDiffPair {
  id: string
  month: string
  from: { label: string; uploaded_at: string }
  to: { label: string; uploaded_at: string }
  changes: SalaDiffChange[]
}

export async function GET() {
  const user = await requireAdmin()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 })
  try {
    const rows = await listMonthDiffs(createAdminSupabase())
    const perMese = new Map<string, typeof rows>()
    for (const r of rows) {
      const l = perMese.get(r.month) ?? []
      l.push(r)
      perMese.set(r.month, l)
    }
    const pairs: SalaDiffPair[] = []
    for (const [month, list] of perMese) {
      for (let i = 1; i < list.length; i++) {
        const prev = list[i - 1]
        const cur = list[i]
        if (!Array.isArray(cur.changes)) continue
        pairs.push({
          id: cur.id,
          month,
          from: { label: prev.filename ?? prev.month, uploaded_at: prev.uploaded_at },
          to: { label: cur.filename ?? cur.month, uploaded_at: cur.uploaded_at },
          changes: cur.changes,
        })
      }
    }
    pairs.sort((a, b) => b.to.uploaded_at.localeCompare(a.to.uploaded_at))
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
    if (!(pdfA instanceof File) || !(pdfB instanceof File)) {
      return NextResponse.json({ error: 'Servono due file PDF' }, { status: 400 })
    }
    if (!/^\d{4}-\d{2}$/.test(month)) {
      return NextResponse.json({ error: 'Mese mancante (YYYY-MM)' }, { status: 400 })
    }
    const [a, b] = await Promise.all([
      parsePdfSchedule(Buffer.from(await pdfA.arrayBuffer()), month),
      parsePdfSchedule(Buffer.from(await pdfB.arrayBuffer()), month),
    ])
    const diff = diffSalaMonths(a.data ?? a.schedule, b.data ?? b.schedule)
    return NextResponse.json({
      diff,
      from: { label: pdfA.name },
      to: { label: pdfB.name },
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 })
  }
}
