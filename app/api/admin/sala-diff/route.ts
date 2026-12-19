import { NextRequest, NextResponse } from 'next/server'
import { createClient, sessionUser } from '@/lib/supabase/server'
import { isAdmin } from '@/types/database'
import { createAdminSupabase } from '@/lib/supabase/admin'
import { parsePdfSchedule } from '@/lib/pdf-parser'
import { diffSalaMonths } from '@/lib/sala-diff'
import { getScheduleSnapshot, listScheduleSnapshots } from '@/lib/queries/sala-snapshots'

export const runtime = 'nodejs'
export const maxDuration = 60

/**
 * /api/admin/sala-diff — SOLO ADMIN (isAdmin, non i manager).
 *
 *  GET  → { snapshots } : tutti i PDF caricati (id, month, filename, uploaded_at)
 *  POST JSON        { fromId, toId }              → diff fra due caricamenti
 *  POST multipart   pdfA, pdfB, month             → diff fra due PDF al volo
 *
 * Le differenze le calcola `diffSalaMonths` (lib/sala-diff) sulla forma
 * compatta v2: qui non si riscrive nessuna regola.
 */
async function requireAdmin() {
  const supabase = await createClient()
  const user = await sessionUser(supabase)
  if (!user || !isAdmin(user.id)) return null
  return user
}

export async function GET() {
  const user = await requireAdmin()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 })
  try {
    const snapshots = await listScheduleSnapshots(createAdminSupabase())
    return NextResponse.json({ snapshots })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const user = await requireAdmin()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 })
  const type = req.headers.get('content-type') ?? ''

  try {
    if (type.includes('multipart/form-data')) {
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
    }

    const body = (await req.json().catch(() => ({}))) as { fromId?: string; toId?: string }
    if (!body.fromId || !body.toId) {
      return NextResponse.json({ error: 'Servono due caricamenti (fromId, toId)' }, { status: 400 })
    }
    const admin = createAdminSupabase()
    const [sa, sb] = await Promise.all([
      getScheduleSnapshot(admin, body.fromId),
      getScheduleSnapshot(admin, body.toId),
    ])
    if (!sa || !sb) {
      return NextResponse.json({ error: 'Caricamento non trovato' }, { status: 404 })
    }
    const diff = diffSalaMonths(sa.schedule, sb.schedule)
    return NextResponse.json({
      diff,
      from: { label: sa.filename ?? sa.month, uploaded_at: sa.uploaded_at },
      to: { label: sb.filename ?? sb.month, uploaded_at: sb.uploaded_at },
    })
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 })
  }
}
