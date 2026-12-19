import type { SupabaseClient } from '@supabase/supabase-js'
import type { SalaDiffChange } from '@/lib/sala-diff'

/**
 * Riga di `sala_schedule_diffs`: un confronto (o il primo caricamento del
 * mese, con `changes` null) con la SOLE celle cambiate fra il PDF «da» e il
 * PDF «a». `source` distingue gli upload da /turnisala ('upload') dai confronti
 * manuali salvati da /admin/differenze ('manual').
 */
export interface SalaDiffRow {
  id: string
  month: string
  source: 'upload' | 'manual'
  filename: string | null
  previous_filename: string | null
  from_date: string | null
  to_date: string | null
  uploaded_at: string
  changes: SalaDiffChange[] | null
}

export interface NuovoDiff {
  month: string
  source: 'upload' | 'manual'
  filename: string | null
  previousFilename: string | null
  fromDate: string | null
  toDate: string | null
  changes: SalaDiffChange[] | null
  userId: string | null
}

/** Salva un confronto (la chiamano parse-pdf e la POST di sala-diff, service role). */
export async function saveDiff(supabase: SupabaseClient, input: NuovoDiff): Promise<string | null> {
  const { data, error } = await supabase
    .from('sala_schedule_diffs')
    .insert({
      month: input.month,
      source: input.source,
      filename: input.filename,
      previous_filename: input.previousFilename,
      from_date: input.fromDate,
      to_date: input.toDate,
      changes: input.changes,
      uploaded_by: input.userId,
    })
    .select('id')
    .maybeSingle()
  if (error) throw error
  return (data as { id: string } | null)?.id ?? null
}

/** Tutte le righe, mese decrescente e poi dal più vecchio. */
export async function listDiffs(supabase: SupabaseClient): Promise<SalaDiffRow[]> {
  const { data, error } = await supabase
    .from('sala_schedule_diffs')
    .select('id, month, source, filename, previous_filename, from_date, to_date, uploaded_at, changes')
    .order('month', { ascending: false })
    .order('uploaded_at', { ascending: true })
  if (error) throw error
  return (data ?? []) as SalaDiffRow[]
}

/**
 * Cambia i giorni di PUBBLICAZIONE di un confronto salvato. Il mese del PDF
 * (`month`) non si tocca: un PDF di gennaio si pubblica a dicembre.
 */
export async function updateDiffDates(
  supabase: SupabaseClient,
  id: string,
  fromDate: string,
  toDate: string,
): Promise<SalaDiffRow | null> {
  const { data, error } = await supabase
    .from('sala_schedule_diffs')
    .update({ from_date: fromDate, to_date: toDate })
    .eq('id', id)
    .select('id, month, source, filename, previous_filename, from_date, to_date, uploaded_at, changes')
    .maybeSingle()
  if (error) throw error
  return (data as SalaDiffRow | null) ?? null
}

/** Elimina un confronto salvato. */
export async function deleteDiff(supabase: SupabaseClient, id: string): Promise<void> {
  const { error } = await supabase.from('sala_schedule_diffs').delete().eq('id', id)
  if (error) throw error
}

/**
 * Ultimo caricamento da /turnisala del mese (anche senza differenze): è il
 * termine «da» del prossimo upload. I manuali non entrano nella catena.
 */
export async function lastUploadDiff(
  supabase: SupabaseClient,
  month: string,
): Promise<{ filename: string | null; to_date: string | null; uploaded_at: string } | null> {
  const { data, error } = await supabase
    .from('sala_schedule_diffs')
    .select('filename, to_date, uploaded_at')
    .eq('month', month)
    .eq('source', 'upload')
    .order('uploaded_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  return (data as { filename: string | null; to_date: string | null; uploaded_at: string } | null) ?? null
}
