import type { SupabaseClient } from '@supabase/supabase-js'

/** Riga di `sala_schedule_snapshots` senza il jsonb (elenchi). */
export interface SalaSnapshotMeta {
  id: string
  month: string
  filename: string | null
  uploaded_at: string
}

/**
 * Salva la copia del PDF appena caricato. La tabella non ha policy RLS: la
 * chiama la route parse-pdf con il client service-role.
 */
export async function saveScheduleSnapshot(
  supabase: SupabaseClient,
  month: string,
  filename: string | null,
  schedule: unknown,
  userId: string | null,
): Promise<void> {
  const { error } = await supabase
    .from('sala_schedule_snapshots')
    .insert({ month, filename, schedule, uploaded_by: userId })
  if (error) throw error
}

/** Tutti gli snapshot, mese decrescente e poi dal più vecchio al più recente. */
export async function listScheduleSnapshots(supabase: SupabaseClient): Promise<SalaSnapshotMeta[]> {
  const { data, error } = await supabase
    .from('sala_schedule_snapshots')
    .select('id, month, filename, uploaded_at')
    .order('month', { ascending: false })
    .order('uploaded_at', { ascending: true })
  if (error) throw error
  return (data ?? []) as SalaSnapshotMeta[]
}

/** Uno snapshot completo (col jsonb) per chiave. */
export async function getScheduleSnapshot(
  supabase: SupabaseClient,
  id: string,
): Promise<(SalaSnapshotMeta & { schedule: unknown }) | null> {
  const { data, error } = await supabase
    .from('sala_schedule_snapshots')
    .select('id, month, filename, uploaded_at, schedule')
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  return (data as (SalaSnapshotMeta & { schedule: unknown }) | null) ?? null
}
