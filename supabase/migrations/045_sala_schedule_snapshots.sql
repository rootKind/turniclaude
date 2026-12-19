-- 045_sala_schedule_snapshots.sql
--
-- Una riga per OGNI PDF caricato (anche più righe per lo stesso mese): è la
-- copia che serve al confronto «che cosa è cambiato fra il PDF del 18/12 e
-- quello del 19/12» (/admin/differenze). `sala_schedule` tiene solo l'ultimo;
-- `sala_upload_history` tiene il nome del file ma non i turni.
--
-- Nessuna policy RLS: la tabella è chiusa al client (service role soltanto),
-- la scrive la route parse-pdf e la legge la route sala-diff, entrambe lato
-- server. Il contenuto è la forma compatta v2 come la salva sala_schedule.
create table if not exists public.sala_schedule_snapshots (
  id           uuid primary key default gen_random_uuid(),
  month        text not null,
  filename     text,
  schedule     jsonb not null,
  uploaded_at  timestamptz not null default now(),
  uploaded_by  uuid references auth.users(id)
);

create index if not exists sala_schedule_snapshots_month_idx
  on public.sala_schedule_snapshots (month, uploaded_at asc);

alter table public.sala_schedule_snapshots enable row level security;
