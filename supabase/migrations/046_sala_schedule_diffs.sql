-- 046_sala_schedule_diffs.sql
--
-- SI SALVANO SOLO LE DIFFERENZE, non il mese intero (decisione 19/12/2026).
-- La 045 copiava tutto il mese compatto (~7 KB) per ogni caricamento; qui la
-- copia viene eliminata e resta UNA riga per caricamento con la sola lista
-- delle celle cambiate rispetto al caricamento precedente dello stesso mese:
--   [{ day, name, from, to }]
-- `changes` NULL = primo caricamento del mese (o precedente in formato v1):
-- non c'è niente da confrontare.
--
-- Il mese aggiornato continua a stare in `sala_schedule` (una riga per mese,
-- sovrascritta come sempre): è lui il termine di paragone del caricamento
-- successivo. Nessuna policy RLS: la tabella la usano solo le route con
-- service role (parse-pdf la scrive, sala-diff la legge).
drop table if exists public.sala_schedule_snapshots;

create table if not exists public.sala_schedule_diffs (
  id                 uuid primary key default gen_random_uuid(),
  month              text not null,
  filename           text,
  previous_filename  text,
  changes            jsonb,
  uploaded_at        timestamptz not null default now(),
  uploaded_by        uuid references auth.users(id)
);

create index if not exists sala_schedule_diffs_month_idx
  on public.sala_schedule_diffs (month, uploaded_at asc);

alter table public.sala_schedule_diffs enable row level security;
