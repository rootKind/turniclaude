import type { SupabaseClient } from '@supabase/supabase-js'
import type { SalaDiffChange } from '@/lib/sala-diff'

/**
 * Riga di `sala_schedule_diffs`: una per caricamento, con le SOLE celle
 * cambiate rispetto al caricamento precedente dello stesso mese. `changes`
 * null = primo caricamento (o precedente non confrontabile).
 */
export interface SalaDiffRow {
  id: string
  month: string
  filename: string | null
  previous_filename: string | null
  uploaded_at: string
  changes: SalaDiffChange[] | null
}

/** Salva il diff appena calcolato (la chiama parse-pdf con service role). */
export async function saveMonthDiff(
  supabase: SupabaseClient,
  input: {
    month: string
    filename: string | null
    previousFilename: string | null
    changes: SalaDiffChange[] | null
    userId: string | null
  },
): Promise<void> {
  const { error } = await supabase.from('sala_schedule_diffs').insert({
    month: input.month,
    filename: input.filename,
    previous_filename: input.previousFilename,
    changes: input.changes,
    uploaded_by: input.userId,
  })
  if (error) throw error
}

/** Tutte le righe, mese decrescente e poi dal caricamento più vecchio. */
export async function listMonthDiffs(supabase: SupabaseClient): Promise<SalaDiffRow[]> {
  const { data, error } = await supabase
    .from('sala_schedule_diffs')
    .select('id, month, filename, previous_filename, uploaded_at, changes')
    .order('month', { ascending: false })
    .order('uploaded_at', { ascending: true })
  if (error) throw error
  return (data ?? []) as SalaDiffRow[]
}

/** Nome dell'ultimo file caricato per un mese (per il campo «da» del diff). */
export async function lastDiffFilename(supabase: SupabaseClient, month: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('sala_schedule_diffs')
    .select('filename')
    .eq('month', month)
    .order('uploaded_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return (data as { filename?: string | null } | null)?.filename ?? null
}
